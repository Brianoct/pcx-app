// Secciones de Admin: cada una a un clic, sin pestañas dentro de pestañas.
export const ADMIN_GROUPS = [
  {
    label: 'Equipo',
    tabs: [
      { key: 'usuarios', label: 'Usuarios', hint: 'Quién entra a la app y con qué puesto.' },
      { key: 'permisos', label: 'Permisos por rol', hint: 'Qué secciones ve cada puesto. Para una sola persona, cámbialo en Usuarios.' },
      { key: 'pagos', label: 'Pagos del mes', hint: 'Comisión, QR y cuenta de cada persona.' },
      { key: 'comisiones', label: 'Comisiones', hint: 'Cuánto gana cada puesto sobre las ventas cobradas.' },
      { key: 'incentivos', label: 'Incentivos', hint: 'Simulación: nada de esto se paga ni lo ve el equipo.' },
      { key: 'accesos', label: 'Accesos', hint: 'Quién entró, cuándo y desde qué dispositivo.' },
      { key: 'convocatorias', label: 'Convocatorias', hint: 'Puestos publicados en «Trabaja con nosotros».' }
    ]
  },
  {
    label: 'Catálogo y costos',
    tabs: [
      { key: 'productos', label: 'Productos', hint: 'Nombre, precios y foto de lo que se cotiza.' },
      { key: 'estructura', label: 'Estructura y costo', hint: 'Ruta, materiales y costo de cada producto.' },
      { key: 'materiales', label: 'Materiales', hint: 'Insumos y cuánto cuestan.' },
      { key: 'equipos', label: 'Equipos', hint: 'Máquinas y cuánto cuestan por hora.' }
    ]
  },
  {
    label: 'Ajustes',
    tabs: [
      { key: 'paneles', label: 'Metas y funciones', hint: 'Metas de ventas y qué partes de la app están encendidas.' },
      { key: 'programas', label: 'Programas', hint: 'Operaciones y misiones; sus tareas van al Plan del día.' },
      { key: 'destinos', label: 'Destinos', hint: 'Lugares de envío escritos a mano que faltan clasificar.' }
    ]
  }
];

export const ADMIN_TABS = ADMIN_GROUPS.flatMap((group) => group.tabs);

// Enlaces guardados con los nombres de antes.
const OLD_KEYS = { roles: 'permisos', equipo: 'usuarios' };

export const adminTab = (search = '') => {
  const raw = new URLSearchParams(search).get('tab') || '';
  const key = OLD_KEYS[raw] || raw;
  return ADMIN_TABS.some((tab) => tab.key === key) ? key : 'usuarios';
};

// «Ventas IA» repetía Clientes (el embudo) y WhatsApp: ahora lleva a Clientes.
export const movedTab = (search = '') => (
  new URLSearchParams(search).get('tab') === 'ventas_ia' ? '/crm?ver=embudo' : null
);

const fold = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Busca cada palabra escrita en cualquiera de los campos, sin importar tildes.
export const matchesText = (row, query, fields) => {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const text = fields.map((field) => fold(row?.[field])).join(' ');
  return words.every((word) => text.includes(word));
};

export const ROLE_LABELS = { 'Almacen Lider': 'Almacén Líder', Almacen: 'Almacén', 'Ventas Lider': 'Ventas Líder', 'Marketing Lider': 'Marketing Líder', Produccion: 'Producción' };
export const roleLabel = (role) => ROLE_LABELS[role] || role;

// ¿La persona ve algo distinto a lo que ve su puesto?
export const hasOwnAccess = (access, roleAccess) => (
  Object.keys(roleAccess || {}).some((key) => Boolean(access?.[key]) !== Boolean(roleAccess[key]))
);

export const LOGIN_VIEWS = [
  { key: 'todos', label: 'Todos' },
  { key: 'alerta', label: 'Con alerta' },
  { key: 'fallidos', label: 'Fallidos' }
];
export const loginView = (logins, view) => (logins || []).filter((login) => {
  if (view === 'fallidos') return !login.success;
  if (view === 'alerta') return Boolean(login.is_shared_device || login.is_new_device);
  return true;
});

// A quién pagar después: la próxima persona de la lista con comisión y QR.
export const nextToPay = (rows, id) => {
  const start = rows.findIndex((row) => row.id === id);
  return rows.slice(start + 1).find((row) => row.amount > 0 && row.qr) || null;
};

// Costo de un equipo, igual que el servidor (lib/equipmentCost.js):
// Bs al mes = reposición ÷ vida útil + gasto mensual; Bs por hora = eso ÷ horas.
export const equipmentCost = (row) => {
  const life = Number(row.useful_life_months || 0);
  const monthly = (life > 0 ? Number(row.replacement_cost_bs || 0) / life : 0) + Number(row.monthly_extra_cost_bs || 0);
  const hours = Number(row.monthly_capacity_units || 0);
  return { monthly, hours, perHour: hours > 0 ? monthly / hours : null };
};

const text = (value) => String(value ?? '').trim();
const optional = (value) => (text(value) === '' ? null : Number(value));
const check = (ok, message) => { if (!ok) throw new Error(message); };
const positive = (value) => Number.isFinite(value) && value >= 0;

export const equipmentPayload = (form) => {
  const body = {
    code: text(form.code).toUpperCase(), name: text(form.name), replacement_cost_bs: Number(form.replacement_cost_bs || 0),
    useful_life_months: optional(form.useful_life_months), monthly_extra_cost_bs: Number(form.monthly_extra_cost_bs || 0),
    monthly_capacity_units: optional(form.monthly_capacity_units), usage_unit: 'horas', notes: text(form.notes) || null
  };
  check(body.code && body.name, 'Faltan el código o el nombre');
  check(positive(body.replacement_cost_bs) && positive(body.monthly_extra_cost_bs), 'Revisa los montos');
  check(body.useful_life_months === null || (Number.isInteger(body.useful_life_months) && body.useful_life_months > 0), 'La vida útil va en meses enteros');
  check(body.monthly_capacity_units === null || body.monthly_capacity_units > 0, 'Las horas deben ser más de 0');
  return body;
};

export const materialPayload = (form) => {
  const body = {
    code: text(form.code).toUpperCase(), name: text(form.name), unit_measure: text(form.unit_measure), unit_cost_bs: Number(form.unit_cost_bs || 0),
    waste_pct: Number(form.waste_pct || 0), reorder_qty: Number(form.reorder_qty || 0), supplier: text(form.supplier) || null, notes: text(form.notes) || null
  };
  check(body.code && body.name && body.unit_measure, 'Faltan el código, el nombre o la unidad');
  check(positive(body.unit_cost_bs) && positive(body.reorder_qty), 'Revisa el costo y la cantidad a comprar');
  check(positive(body.waste_pct) && body.waste_pct <= 100, 'La merma va de 0 a 100');
  return body;
};

// Fila del catálogo a formulario y de vuelta a lo que espera el servidor.
export const productForm = (row = {}) => ({
  sku: row.sku || '', name: row.name || '', description: row.description || '', sf: row.sf ?? row.sf_price ?? '', cf: row.cf ?? row.cf_price ?? '',
  product_line: row.product_line ?? (row.sku ? '' : 'acero'), product_type: row.product_type || '', material: row.material ?? (row.sku ? '' : 'metal')
});
export const productPayload = (form) => {
  const body = {
    name: text(form.name), description: text(form.description), sf: Number(form.sf || 0), cf: Number(form.cf || 0),
    product_line: form.product_line || null, product_type: form.product_type || null, material: form.material || null
  };
  check(body.name, 'Falta el nombre');
  check(positive(body.sf) && positive(body.cf), 'Revisa los precios');
  return body;
};
