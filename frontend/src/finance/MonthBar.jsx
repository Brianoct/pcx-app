import NavIcon from '../NavIcon';
import { shiftMonth } from '../stats/statsRules';
import { monthTitle } from './financeRules';

// Mes a la vista con flechas. No pasa del mes en curso.
export default function MonthBar({ month, current, onChange, children }) {
  return (
    <div className="fi-bar">
      <div className="fi-month">
        <button type="button" aria-label="Mes anterior" disabled={month <= '2024-01'} onClick={() => onChange(shiftMonth(month, -1))}><span className="crm-back-arrow"><NavIcon name="chevron" size={18} /></span></button>
        <strong>{monthTitle(month)}</strong>
        <button type="button" aria-label="Mes siguiente" disabled={month >= current} onClick={() => onChange(shiftMonth(month, 1))}><NavIcon name="chevron" size={18} /></button>
      </div>
      {children}
    </div>
  );
}
