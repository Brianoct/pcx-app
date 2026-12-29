import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import UserManagement from './UserManagement';
import RoleConfiguration from './RoleConfiguration';
import CommissionConfig from './CommissionConfig';
import Commissions from './Commissions';
import CareersAdmin from './CareersAdmin';
import LoginAuditAdmin from './LoginAuditAdmin';
import ProductCatalogAdmin from './ProductCatalogAdmin';
import ProductStructureAdmin from './ProductStructureAdmin';
import MaterialsCatalogAdmin from './MaterialsCatalogAdmin';
import EquipmentCatalogAdmin from './EquipmentCatalogAdmin';
import PanelsAdmin from './PanelsAdmin';
import PlanningAdmin from './PlanningAdmin';
import GeoDestinosAdmin from './GeoDestinosAdmin';
import { adminView, groupPath } from './adminRules';
import '../stock.css';
import '../crm.css';
import './admin.css';

const VIEWS = {
  comisiones: Commissions,
  porcentajes: CommissionConfig,
  usuarios: UserManagement,
  permisos: RoleConfiguration,
  accesos: LoginAuditAdmin,
  convocatorias: CareersAdmin,
  productos: ProductCatalogAdmin,
  estructura: ProductStructureAdmin,
  materiales: MaterialsCatalogAdmin,
  equipos: EquipmentCatalogAdmin,
  paneles: PanelsAdmin,
  programas: PlanningAdmin,
  destinos: GeoDestinosAdmin
};

// Una página de Admin: sus pestañas arriba y la sección a todo el ancho.
export default function AdminPanel({ token, group: groupKey }) {
  const { search } = useLocation();
  const navigate = useNavigate();
  const { redirect, group, tab } = adminView(groupKey, search);
  if (redirect) return <Navigate to={redirect} replace />;
  const View = VIEWS[tab.key];
  return (
    <div className="ad-shell">
      <nav className="ad-tabs" aria-label={group.label}>
        {group.tabs.map((item) => (
          <button key={item.key} type="button" aria-current={item.key === tab.key ? 'page' : undefined} onClick={() => navigate(`${groupPath(group)}?tab=${item.key}`)}>{item.short || item.label}</button>
        ))}
      </nav>
      {tab.hint && <p className="ad-hint">{tab.hint}</p>}
      <View token={token} />
    </div>
  );
}
