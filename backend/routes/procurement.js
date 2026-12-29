const express = require('express');
const { pool } = require('../db');
const { isPgUndefinedTableError } = require('../db');
const { authenticateToken } = require('../lib/authMiddleware');
const { ACTIVE_INVENTORY_SCOPES } = require('../lib/inventory');
const { replaceProductProcessSteps } = require('../lib/kanban');
const { ROLE_KEYS, canAccessPanel, normalizeRole } = require('../lib/rbac');
const { validateProductSku } = require('../lib/products');
const { loadUserContext } = require('../lib/users');
const {
  OPEN_STATUSES,
  buildPurchaseRequestRow,
  normalizeRequestPriority,
  normalizeRequestStatus,
  parsePositiveQuantity
} = require('../lib/procurement');

const router = express.Router();

const ensureComprasAccess = async (req, res) => {
  const userContext = await loadUserContext(req.user.id);
  if (!userContext) {
    res.status(401).json({ error: 'Usuario no encontrado' });
    return null;
  }
  if (!canAccessPanel(userContext.panel_access, userContext.role, 'compras_panel')) {
    res.status(403).json({ error: 'No tienes acceso a Compras' });
    return null;
  }
  return userContext;
};

const REQUEST_SELECT = `
  r.id, r.material_id, r.material_code, r.material_name, r.unit_measure,
  r.quantity, r.scan_count, r.status, r.priority, r.note, r.store_location,
  r.requested_by, requester.email AS requested_by_email,
  r.purchased_by, r.purchased_at, r.received_by, r.received_at,
  r.created_at, r.updated_at, r.unit_price_bs, m.supplier,
  m.unit_cost_bs AS current_unit_cost`;

const resolveMaterialByToken = async (token) => {
  const value = String(token || '').trim();
  if (!value) return null;
  const byToken = await pool.query(
    `SELECT id, code, name, unit_measure, reorder_qty, supplier, qr_token, is_active
     FROM production_material_catalog
     WHERE qr_token = $1`,
    [value]
  );
  if (byToken.rowCount > 0) return byToken.rows[0];
  // Fallback: allow scanning by material code (URL-safe) for resilience.
  const byCode = await pool.query(
    `SELECT id, code, name, unit_measure, reorder_qty, supplier, qr_token, is_active
     FROM production_material_catalog
     WHERE UPPER(code) = UPPER($1)`,
    [value]
  );
  return byCode.rows[0] || null;
};

const findOpenRequest = async (materialId) => {
  const res = await pool.query(
    `SELECT id, quantity, scan_count, status
     FROM material_purchase_requests
     WHERE material_id = $1 AND status = ANY($2::text[])
     ORDER BY id DESC
     LIMIT 1`,
    [materialId, OPEN_STATUSES]
  );
  return res.rows[0] || null;
};

// ─── Resolve a scanned material (any authenticated user) ─────────────────────
router.get('/api/procurement/materials/:token', authenticateToken, async (req, res) => {
  try {
    const material = await resolveMaterialByToken(req.params.token);
    if (!material) return res.status(404).json({ error: 'Material no encontrado' });
    const openRequest = await findOpenRequest(material.id);
    res.json({
      material: {
        id: Number(material.id),
        code: String(material.code || '').toUpperCase(),
        name: material.name,
        unit_measure: material.unit_measure,
        reorder_qty: Number(material.reorder_qty || 0),
        supplier: material.supplier || null,
        is_active: Boolean(material.is_active)
      },
      open_request: openRequest ? { id: Number(openRequest.id), quantity: Number(openRequest.quantity), scan_count: Number(openRequest.scan_count), status: openRequest.status } : null
    });
  } catch (err) {
    if (isPgUndefinedTableError(err)) return res.status(503).json({ error: 'Compras no inicializado. Falta aplicar migración.' });
    console.error('Resolve material error:', err);
    res.status(500).json({ error: 'No se pudo resolver el material' });
  }
});

// ─── Scan / add a material to the shopping list (any authenticated user) ──────
router.post('/api/procurement/scan', authenticateToken, async (req, res) => {
  const { token, material_id: materialIdRaw, quantity, note, store_location, priority } = req.body || {};
  try {
    let material = null;
    if (token) {
      material = await resolveMaterialByToken(token);
    } else if (materialIdRaw !== undefined) {
      const id = Number.parseInt(materialIdRaw, 10);
      if (Number.isInteger(id) && id > 0) {
        const r = await pool.query(
          `SELECT id, code, name, unit_measure, reorder_qty, supplier, is_active
           FROM production_material_catalog WHERE id = $1`,
          [id]
        );
        material = r.rows[0] || null;
      }
    }
    if (!material) return res.status(404).json({ error: 'Material no encontrado' });
    if (material.is_active === false) return res.status(400).json({ error: 'El material está inactivo' });

    const reorderQty = Number(material.reorder_qty || 0);
    const addQty = parsePositiveQuantity(quantity) || (reorderQty > 0 ? reorderQty : 1);
    const normalizedPriority = normalizeRequestPriority(priority) || 'normal';
    const noteText = note ? String(note).slice(0, 1000) : null;
    const location = store_location ? String(store_location).slice(0, 120) : null;

    // Atomic two-bin upsert: at most one open card per material (enforced by the
    // partial unique index idx_material_purchase_requests_open). Concurrent scans
    // of the same empty bin accumulate onto the same card instead of racing into a
    // duplicate-key 500. `(xmax = 0)` is true only for a fresh INSERT, false when
    // the ON CONFLICT path updated an existing row.
    const upserted = await pool.query(
      `INSERT INTO material_purchase_requests
         (material_id, material_code, material_name, unit_measure, quantity, scan_count,
          status, priority, note, store_location, requested_by)
       VALUES ($1, $2, $3, $4, $5, 1, 'pending', $6, $7, $8, $9)
       ON CONFLICT (material_id) WHERE status IN ('pending', 'purchased')
       DO UPDATE SET
         quantity = material_purchase_requests.quantity + EXCLUDED.quantity,
         scan_count = material_purchase_requests.scan_count + 1,
         priority = CASE WHEN EXCLUDED.priority = 'urgent' THEN 'urgent' ELSE material_purchase_requests.priority END,
         note = COALESCE(EXCLUDED.note, material_purchase_requests.note),
         store_location = COALESCE(EXCLUDED.store_location, material_purchase_requests.store_location),
         updated_at = NOW()
       RETURNING id, material_id, material_code, material_name, unit_measure, quantity, scan_count, status, priority, note, store_location, requested_by, purchased_by, purchased_at, received_by, received_at, created_at, updated_at, (xmax = 0) AS was_inserted`,
      [material.id, String(material.code || '').toUpperCase(), material.name, material.unit_measure, addQty, normalizedPriority, noteText, location, req.user.id]
    );
    const row = upserted.rows[0];
    const wasExisting = row.was_inserted === false;
    res.status(201).json({
      message: wasExisting ? 'Material actualizado en la lista de compras' : 'Material agregado a la lista de compras',
      request: buildPurchaseRequestRow({ ...row, supplier: material.supplier || null }),
      was_existing: wasExisting
    });
  } catch (err) {
    if (isPgUndefinedTableError(err)) return res.status(503).json({ error: 'Compras no inicializado. Falta aplicar migración.' });
    console.error('Procurement scan error:', err);
    res.status(500).json({ error: 'No se pudo agregar el material a compras' });
  }
});

// ─── Procurement board: list requests ────────────────────────────────────────
router.get('/api/procurement/requests', authenticateToken, async (req, res) => {
  if (!(await ensureComprasAccess(req, res))) return;
  const statusFilter = normalizeRequestStatus(req.query.status);
  try {
    const params = [];
    // Lo recibido queda a la vista dos meses; después solo cuenta en los totales.
    let whereSql = "WHERE r.status <> 'cancelled' AND (r.status <> 'received' OR COALESCE(r.received_at, r.updated_at) > NOW() - INTERVAL '60 days')";
    if (statusFilter) {
      params.push(statusFilter);
      whereSql = `WHERE r.status = $${params.length}`;
    }
    const result = await pool.query(
      `SELECT ${REQUEST_SELECT}
       FROM material_purchase_requests r
       LEFT JOIN users requester ON requester.id = r.requested_by
       LEFT JOIN production_material_catalog m ON m.id = r.material_id
       ${whereSql}
       ORDER BY
         CASE r.status WHEN 'pending' THEN 1 WHEN 'purchased' THEN 2 WHEN 'received' THEN 3 ELSE 4 END,
         CASE r.priority WHEN 'urgent' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
         r.created_at DESC`,
      params
    );
    res.json(result.rows.map(buildPurchaseRequestRow));
  } catch (err) {
    if (isPgUndefinedTableError(err)) return res.json([]);
    console.error('Procurement list error:', err);
    res.status(500).json({ error: 'No se pudo cargar la lista de compras' });
  }
});

// ─── Active materials (for manual add on the board) ──────────────────────────
router.get('/api/procurement/materials', authenticateToken, async (req, res) => {
  if (!(await ensureComprasAccess(req, res))) return;
  try {
    const result = await pool.query(
      `SELECT id, code, name, unit_measure, reorder_qty, supplier, qr_token
       FROM production_material_catalog
       WHERE is_active = TRUE
       ORDER BY UPPER(name) ASC, UPPER(code) ASC`
    );
    res.json(result.rows.map((row) => ({
      id: Number(row.id),
      code: String(row.code || '').toUpperCase(),
      name: row.name,
      unit_measure: row.unit_measure,
      reorder_qty: Number(row.reorder_qty || 0),
      supplier: row.supplier || null,
      qr_token: row.qr_token
    })));
  } catch (err) {
    if (isPgUndefinedTableError(err)) return res.json([]);
    console.error('Procurement materials error:', err);
    res.status(500).json({ error: 'No se pudieron cargar los materiales' });
  }
});

// ─── Update a request (status / quantity / priority / note) ──────────────────
router.patch('/api/procurement/requests/:id', authenticateToken, async (req, res) => {
  const userContext = await ensureComprasAccess(req, res);
  if (!userContext) return;
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ID inválido' });

  const sets = [];
  const values = [];
  const assign = (col, val) => { values.push(val); sets.push(`${col} = $${values.length}`); };

  if (req.body?.status !== undefined) {
    const status = normalizeRequestStatus(req.body.status);
    if (!status) return res.status(400).json({ error: 'Estado inválido' });
    assign('status', status);
    if (status === 'purchased') {
      assign('purchased_by', req.user.id);
      sets.push('purchased_at = NOW()');
    } else if (status === 'received') {
      assign('received_by', req.user.id);
      sets.push('received_at = NOW()');
    } else if (status === 'pending') {
      // Deshacer: ya no cuenta como compra del mes.
      sets.push('purchased_by = NULL', 'purchased_at = NULL', 'received_by = NULL', 'received_at = NULL', 'unit_price_bs = NULL');
    }
  }
  if (req.body?.quantity !== undefined) {
    const qty = parsePositiveQuantity(req.body.quantity);
    if (qty === null) return res.status(400).json({ error: 'Cantidad inválida' });
    assign('quantity', qty);
  }
  if (req.body?.priority !== undefined) {
    const priority = normalizeRequestPriority(req.body.priority);
    if (!priority) return res.status(400).json({ error: 'Prioridad inválida' });
    assign('priority', priority);
  }
  if (req.body?.note !== undefined) {
    assign('note', req.body.note ? String(req.body.note).slice(0, 1000) : null);
  }
  if (req.body?.store_location !== undefined) {
    assign('store_location', req.body.store_location ? String(req.body.store_location).slice(0, 120) : null);
  }
  // Precio pagado por unidad: se guarda en la solicitud Y actualiza el costo
  // del material en el catálogo (último precio) — de ahí sale Rentabilidad.
  let unitPrice = null;
  if (req.body?.unit_price_bs !== undefined) {
    unitPrice = Number(req.body.unit_price_bs);
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      return res.status(400).json({ error: 'Precio unitario inválido' });
    }
    assign('unit_price_bs', unitPrice);
  }
  if (sets.length === 0) return res.status(400).json({ error: 'No se enviaron cambios' });

  sets.push('updated_at = NOW()');
  values.push(id);
  try {
    const result = await pool.query(
      `UPDATE material_purchase_requests SET ${sets.join(', ')}
       WHERE id = $${values.length}
       RETURNING id, material_id, material_code, material_name, unit_measure, quantity, scan_count, status, priority, note, store_location, requested_by, purchased_by, purchased_at, received_by, received_at, created_at, updated_at, unit_price_bs`,
      values
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Solicitud no encontrada' });
    if (unitPrice !== null && result.rows[0].material_id) {
      await pool.query(
        'UPDATE production_material_catalog SET unit_cost_bs = $1, updated_at = NOW() WHERE id = $2',
        [unitPrice, result.rows[0].material_id]
      );
    }
    res.json({ message: 'Solicitud actualizada', request: buildPurchaseRequestRow(result.rows[0]) });
  } catch (err) {
    console.error('Procurement update error:', err);
    res.status(500).json({ error: 'No se pudo actualizar la solicitud' });
  }
});

// ─── Delete a request ────────────────────────────────────────────────────────
router.delete('/api/procurement/requests/:id', authenticateToken, async (req, res) => {
  if (!(await ensureComprasAccess(req, res))) return;
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ID inválido' });
  try {
    const result = await pool.query('DELETE FROM material_purchase_requests WHERE id = $1 RETURNING id', [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Solicitud no encontrada' });
    res.json({ message: 'Solicitud eliminada', id });
  } catch (err) {
    console.error('Procurement delete error:', err);
    res.status(500).json({ error: 'No se pudo eliminar la solicitud' });
  }
});

// ─── Resale products (start_process = 'comprar') ─────────────────────────────
// These are bought, not produced: when a sede's stock falls below min the
// product appears here as a purchase suggestion up to the max level, mirroring
// the production board's (s,S) logic.

router.get('/api/procurement/product-suggestions', authenticateToken, async (req, res) => {
  const userContext = await ensureComprasAccess(req, res);
  if (!userContext) return;
  try {
    const rowsRes = await pool.query(
      `SELECT p.sku, p.name,
              p.stock_cochabamba, p.stock_santacruz, p.stock_lima,
              p.min_stock_cochabamba, p.min_stock_santacruz, p.min_stock_lima,
              p.max_stock_cochabamba, p.max_stock_santacruz, p.max_stock_lima
       FROM products p
       JOIN production_process_routes r ON UPPER(r.sku) = UPPER(p.sku)
       WHERE p.is_active = TRUE
         AND r.start_process = 'comprar'
       ORDER BY UPPER(p.name)`
    );

    const resaleProducts = [];
    const suggestions = [];
    for (const row of rowsRes.rows || []) {
      resaleProducts.push({ sku: String(row.sku || '').toUpperCase(), name: row.name });
      for (const scope of ACTIVE_INVENTORY_SCOPES) {
        const stock = Math.max(0, Number.parseInt(row[scope.stockField], 10) || 0);
        const minStock = Math.max(0, Number.parseInt(row[scope.minField], 10) || 0);
        const maxStock = Math.max(0, Number.parseInt(row[scope.maxField], 10) || 0);
        const target = Math.max(minStock, maxStock);
        if (minStock <= 0 || stock >= minStock) continue;
        suggestions.push({
          sku: String(row.sku || '').toUpperCase(),
          name: row.name,
          store_location: scope.canonical,
          stock,
          min_stock: minStock,
          max_stock: maxStock,
          suggested_qty: Math.max(0, target - stock)
        });
      }
    }

    const payload = { suggestions, resale_products: resaleProducts };

    // Admins also get the full product list so they can mark/unmark resale.
    if (normalizeRole(userContext.role || '') === ROLE_KEYS.admin) {
      const allRes = await pool.query(
        `SELECT p.sku, p.name, COALESCE(r.start_process, '') AS start_process
         FROM products p
         LEFT JOIN production_process_routes r ON UPPER(r.sku) = UPPER(p.sku)
         WHERE p.is_active = TRUE
         ORDER BY UPPER(p.name)`
      );
      payload.all_products = allRes.rows.map((row) => ({
        sku: String(row.sku || '').toUpperCase(),
        name: row.name,
        is_resale: row.start_process === 'comprar'
      }));
    }

    res.json(payload);
  } catch (err) {
    console.error('Product suggestions error:', err);
    res.status(500).json({ error: 'No se pudieron cargar sugerencias de compra' });
  }
});

// Mark / unmark a product as resale (admin). Resale products leave the
// production board (steps removed, active cards deactivated); unmarking
// regenerates a standard production route.
router.post('/api/procurement/resale/:sku', authenticateToken, async (req, res) => {
  const userContext = await ensureComprasAccess(req, res);
  if (!userContext) return;
  if (normalizeRole(userContext.role || '') !== ROLE_KEYS.admin) {
    return res.status(403).json({ error: 'Solo admin puede cambiar el tipo de producto' });
  }
  try {
    const sku = validateProductSku(req.params.sku);
    const makeResale = req.body?.resale !== false;

    const productRes = await pool.query(
      'SELECT sku FROM products WHERE UPPER(sku) = $1 AND is_active = TRUE',
      [sku]
    );
    if (productRes.rowCount === 0) {
      return res.status(404).json({ error: 'Producto no encontrado o inactivo' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (makeResale) {
        await client.query(
          `INSERT INTO production_process_routes (sku, start_process, updated_by, updated_at)
           VALUES ($1, 'comprar', $2, NOW())
           ON CONFLICT (sku) DO UPDATE
           SET start_process = 'comprar', updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
          [sku, req.user.id]
        );
        await client.query('DELETE FROM product_process_steps WHERE UPPER(sku) = $1', [sku]);
        await client.query(
          `UPDATE production_kanban_cards
           SET is_active = FALSE, updated_at = NOW()
           WHERE UPPER(sku) = $1 AND source = 'min_stock' AND is_active = TRUE`,
          [sku]
        );
      } else {
        await client.query(
          `INSERT INTO production_process_routes (sku, start_process, updated_by, updated_at)
           VALUES ($1, 'corte_laser', $2, NOW())
           ON CONFLICT (sku) DO UPDATE
           SET start_process = 'corte_laser', updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
          [sku, req.user.id]
        );
        await replaceProductProcessSteps(client, sku, 'corte_laser');
      }
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
    }

    res.json({
      message: makeResale
        ? 'Producto marcado como reventa (se compra, no se fabrica)'
        : 'Producto devuelto a producción (ruta corte láser; ajústala en Estructura)',
      sku,
      is_resale: makeResale
    });
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('Resale toggle error:', err);
    res.status(500).json({ error: 'No se pudo actualizar el tipo de producto' });
  }
});

module.exports = router;
