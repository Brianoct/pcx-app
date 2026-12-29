import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import UserManagement from './UserManagement';
import RoleConfiguration from './RoleConfiguration';
import CommissionConfig from './CommissionConfig';
import PayrollPanel from './PayrollPanel';
import IncentivosPanel from './IncentivosPanel';
import CareersAdmin from './CareersAdmin';
import LoginAuditAdmin from './LoginAuditAdmin';
import ProductCatalogAdmin from './ProductCatalogAdmin';
import ProductStructureAdmin from './ProductStructureAdmin';
import MaterialsCatalogAdmin from './MaterialsCatalogAdmin';
import EquipmentCatalogAdmin from './EquipmentCatalogAdmin';
import PanelsAdmin from './PanelsAdmin';
import PlanningAdmin from './PlanningAdmin';
import GeoDestinosAdmin from './GeoDestinosAdmin';
import { ADMIN_GROUPS, ADMIN_TABS, adminTab, movedTab } from './adminRules';
import '../stock.css';
import '../crm.css';
import './admin.css';

const VIEWS = {
  usuarios: UserManagement,
  permisos: RoleConfiguration,
  pagos: PayrollPanel,
  comisiones: CommissionConfig,
  incentivos: IncentivosPanel,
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

export default function AdminPanel({ token }) {
  const { search } = useLocation();
  const navigate = useNavigate();
  const moved = movedTab(search);
  if (moved) return <Navigate to={moved} replace />;

  const active = adminTab(search);
  const { label, hint } = ADMIN_TABS.find((tab) => tab.key === active);
  const View = VIEWS[active];
  const open = (key) => navigate(`/admin?tab=${key}`);

  return (
    <div className="ad-shell">
      <nav className="ad-nav" aria-label="Secciones de Admin">
        {ADMIN_GROUPS.map((group) => (
          <div key={group.label}>
            <p>{group.label}</p>
            {group.tabs.map((tab) => (
              <button key={tab.key} type="button" aria-current={tab.key === active ? 'page' : undefined} onClick={() => open(tab.key)}>{tab.label}</button>
            ))}
          </div>
        ))}
      </nav>
      <select className="ad-nav-phone" value={active} onChange={(event) => open(event.target.value)} aria-label="Sección de Admin">
        {ADMIN_GROUPS.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.tabs.map((tab) => <option key={tab.key} value={tab.key}>{tab.label}</option>)}
          </optgroup>
        ))}
      </select>
      <section className="ad-main">
        <header className="ad-title"><h2>{label}</h2><p>{hint}</p></header>
        <View token={token} />
      </section>
    </div>
  );
}
