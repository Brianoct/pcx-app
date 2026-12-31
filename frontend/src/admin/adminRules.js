// Secciones de Admin. Cada grupo es una página del menú y sus pestañas van
// arriba, en una sola fila: así la información usa todo el ancho.
export const ADMIN_GROUPS = [
  {
    key: 'comisiones', label: 'Comisiones',
    tabs: [
      { key: 'comisiones', label: 'Comisiones del mes' },
      { key: 'porcentajes', label: 'Porcentajes' }
    ]
  },
  {
    key: 'equipo', label: 'Equipo',
    tabs: [
      { key: 'usuarios', label: 'Usuarios' },
      { key: 'permisos', label: 'Permisos por rol', short: 'Permisos', hint: 'Qué secciones ve cada puesto. Para una sola persona, cámbialo en Usuarios.' },
      { key: 'accesos', label: 'Accesos' },
      { key: 'convocatorias', label: 'Convocatorias' }
    ]
  },
  {
    key: 'catalogo', label: 'Catálogo y costos',
    tabs: [
      { key: 'productos', label: 'Productos' },
      { key: 'estructura', label: 'Estructura y costo', short: 'Estructura' },
      { key: 'materiales', label: 'Materiales' },
      { key: 'equipos', label: 'Equipos' }
    ]
  },
  {
    key: 'ajustes', label: 'Ajustes',
    tabs: [
      { key: 'paneles', label: 'Metas y funciones' },
      { key: 'programas', label: 'Programas', hint: 'Operaciones y misiones; sus tareas van al Plan del día.' },
      { key: 'destinos', label: 'Destinos', hint: 'Lugares de envío escritos a mano que faltan clasificar.' }
    ]
  }
];

export const ADMIN_TABS = ADMIN_GROUPS.flatMap((group) => group.tabs);
export const groupPath = (group) => `/admin/${group.key}`;

// Enlaces guardados con los nombres de antes. Incentivos ya no existe.
const OLD_KEYS = { roles: 'permisos', equipo: 'usuarios', pagos: 'comisiones', incentivos: 'comisiones' };

// Qué se abre con una dirección. `redirect`: la dirección correcta cuando es
// una de antes (/admin?tab=…) o la pestaña es de otro grupo.
export const adminView = (groupKey, search = '') => {
  const params = new URLSearchParams(search);
  const raw = params.get('tab') || '';
  // «Ventas IA» repetía Clientes (el embudo) y WhatsApp: ahora lleva a Clientes.
  if (raw === 'ventas_ia') return { redirect: '/crm?ver=embudo' };
  const wanted = OLD_KEYS[raw] || raw;
  const here = ADMIN_GROUPS.find((group) => group.key === groupKey);
  const group = ADMIN_GROUPS.find((item) => item.tabs.some((tab) => tab.key === wanted)) || here || ADMIN_GROUPS.find((item) => item.key === 'equipo');
  const tab = group.tabs.find((item) => item.key === wanted) || group.tabs[0];
  if (group === here && (!raw || raw === tab.key)) return { group, tab };
  params.set('tab', tab.key);
  return { redirect: `${groupPath(group)}?${params}` };
};

const fold = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Busca cada palabra escrita en cualquiera de los campos, sin importar tildes.
export const matchesText = (row, query, fields) => {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const text = fields.map((field) => fold(row?.[field])).join(' ');
  return words.every((word) => text.includes(word));
};

export const ROLE_LABELS = { 'Almacen Lider': 'Almacén Líder', Almacen: 'Almacén', 'Ventas Lider': 'Ventas Líder', 'Marketing Lider': 'Marketing Líder', Produccion: 'Producción' };
export const roleLabel = (role) => ROLE_LABELS[role] || role;
// «Almacén y Ventas» para quien tiene segundo puesto.
export const jobLabel = (user) => [user?.role, user?.second_role].filter(Boolean).map(roleLabel).join(' y ');

// ¿La persona ve algo distinto a lo que ve su puesto?
export const hasOwnAccess = (access, roleAccess) => (
  Object.keys(roleAccess || {}).some((key) => Boolean(access?.[key]) !== Boolean(roleAccess[key]))
);

// Permisos con segundo puesto en Ventas: los suyos más los de Ventas. Al
// quitarlo se van los de Ventas que no son de su puesto. Igual que el servidor.
export const accessWithSales = (access, sales, on = true, main = {}) => Object.fromEntries(Object.entries(access || {}).map(([key, value]) => (
  [key, on ? Boolean(value || sales?.[key]) : Boolean(value && !(sales?.[key] && !main?.[key]))]
)));
export const secondRoleForm = (user, today) => ({
  second: Boolean(user?.second_role), second_role_percent: String(Number(user?.second_role_percent ?? 5)), second_role_since: user?.second_role_since || today
});
export const secondRoleBody = (form) => (form.second
  ? { second_role: 'Ventas', second_role_percent: Number(form.second_role_percent), second_role_since: form.second_role_since }
  : { second_role: null });

// Turnos de la semana, primero a quien le toca y luego de menos a más clientes.
export const turnRows = (turns, users = []) => (turns?.rows || []).map((row) => {
  const user = (users || []).find((item) => Number(item.id) === Number(row.user_id));
  return { id: Number(row.user_id), name: user?.display_name || String(user?.email || '').split('@')[0] || 'Sin nombre', customers: Number(row.customers) || 0, next: Number(row.user_id) === Number(turns.next_user_id) };
}).sort((a, b) => b.next - a.next || a.customers - b.customers || a.name.localeCompare(b.name, 'es'));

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

// Una fila por persona, de mayor a menor. Sale de las comisiones y no de los
// usuarios: así un mes cerrado conserva a quien ya no trabaja aquí.
export const commissionRows = (data, before, users = []) => {
  const people = new Map((Array.isArray(users) ? users : []).map((user) => [Number(user.id), user]));
  const last = new Map((before?.users || []).map((row) => [Number(row.user_id), Number(row.commission) || 0]));
  return (data?.users || []).map((row) => {
    const id = Number(row.user_id);
    const user = people.get(id) || {};
    return {
      ...row, id, amount: Number(row.commission) || 0, before: last.get(id) || 0,
      name: row.display_name || user.display_name || String(row.email || '').split('@')[0] || 'Sin nombre',
      qr: user.payment_qr_url || '', avatar: user.avatar_url || '', payment_info: user.payment_info, national_id: user.national_id, phone: user.phone
    };
  }).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'es'));
};
// «12% de sus ventas (8.400 Bs)». Los meses cerrados antes solo guardaban un texto.
// Con segundo puesto son dos partes: la de su puesto y la de sus ventas.
const partText = (part, money) => `${Number(part.percent).toLocaleString('es-BO')}% de ${part.base_label} (${money(part.base)})`;
export const commissionSource = (row, money) => (
  row.base_label ? [row, row.second].filter(Boolean).map((part) => partText(part, money)).join(' + ') : row.source || ''
);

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
