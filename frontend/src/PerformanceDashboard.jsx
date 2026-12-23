import { useState, useEffect, useMemo } from 'react';
import { canAccessPanel, normalizeRole } from './roleAccess';
import { apiRequest } from './apiClient';

const isSalesRole = (roleValue = '') => {
  const r = normalizeRole(roleValue);
  return r === 'ventas' || r === 'sales' || r === 'vendedor';
};

const isVentasLiderRole = (roleValue = '') => normalizeRole(roleValue).includes('ventas lider');

const formatMoney = (value) => `${Number(value || 0).toFixed(2)} Bs`;

function KpiCard({ label, value, hint, accent = '#3b82f6' }) {
  return (
    <div style={{
      background: '#ffffff',
      border: '1px solid #e7e0d8',
      borderRadius: '12px',
      padding: '14px'
    }}>
      <div style={{ color: '#78716c', fontSize: '0.85rem', marginBottom: '6px' }}>{label}</div>
      <div style={{ color: accent, fontWeight: '800', fontSize: '1.35rem', lineHeight: 1.2 }}>{value}</div>
      {hint && <div style={{ color: '#a8a29e', fontSize: '0.8rem', marginTop: '4px' }}>{hint}</div>}
    </div>
  );
}

function PerformanceDashboard({ token, user, role, access }) {
  const [rows, setRows] = useState([]);
  const [personal, setPersonal] = useState(null);
  const [commissionInfo, setCommissionInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [commissionSettings, setCommissionSettings] = useState(null);

  const canViewGlobal = canAccessPanel(access, 'rendimientoGlobal');
  const canViewIndividual = canAccessPanel(access, 'rendimientoIndividual');
  const viewMode = canViewGlobal ? 'global' : 'individual';
  const isVentasLider = isVentasLiderRole(role || '');
  const normalizedCurrentRole = normalizeRole(role || '');
  const isAlmacenRole = normalizedCurrentRole === 'almacen' || normalizedCurrentRole === 'almacen lider';

  useEffect(() => {
    const fetchDashboard = async () => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({
          team: viewMode === 'global' ? 'true' : 'false',
          month: selectedMonth,
          year: selectedYear
        });
        const commissionParams = new URLSearchParams({
          month: selectedMonth,
          year: selectedYear
        });

        const [perfRes, commissionRes, settingsRes, ordersRes] = await Promise.all([
          apiRequest(`/api/performance?${params.toString()}`, { token }),
          apiRequest(`/api/commission/current?${commissionParams.toString()}`, { token }),
          apiRequest('/api/commission/settings', { token }),
          viewMode === 'individual'
            ? apiRequest(`/api/commission/current/orders?${commissionParams.toString()}`, { token }).catch(() => null)
            : Promise.resolve(null)
        ]);

        const perfData = perfRes;
        const commissionData = commissionRes;
        const settingsData = settingsRes;
        setCommissionInfo(commissionData);
        setCommissionSettings(settingsData);

        if (viewMode === 'individual') {
          const source = Array.isArray(perfData) ? perfData[0] : perfData;
          const warehouseOrders = Number(ordersRes?.orders_count || 0);
          const warehouseSalesTotal = Number(ordersRes?.total_sales || 0);
          const warehouseLocalStore = String(ordersRes?.criteria?.local_store_match || '').trim();
          setPersonal({
            vendor: user?.email || 'Mi usuario',
            cotizaciones: Number(source?.cotizaciones_confirmadas || 0),
            totalVentas: isAlmacenRole
              ? warehouseSalesTotal
              : Number(source?.ventas_totales || 0),
            pedidosEnviados: warehouseOrders,
            localStore: warehouseLocalStore,
            comision: Number(commissionData?.commission || 0),
            rate: Number(commissionData?.breakdown?.rate || 0),
            isTopSeller: Boolean(commissionData?.isTopSeller),
            source: commissionData?.breakdown?.source || ''
          });
          setRows([]);
          return;
        }

        const baseRows = (Array.isArray(perfData) ? perfData : []).map((item) => ({
          userId: Number(item.user_id),
          vendor: item.usuario || item.vendedor || 'Desconocido',
          role: item.rol || '',
          cotizaciones: Number(item.cotizaciones_confirmadas || 0),
          totalVentas: Number(item.ventas_totales || 0)
        }));

        const sellerRows = baseRows
          .filter((r) => isSalesRole(r.role))
          .sort((a, b) => b.totalVentas - a.totalVentas);
        const topSellerId = sellerRows.length > 0 ? sellerRows[0].userId : null;
        const salesTeamTotal = sellerRows.reduce((sum, r) => sum + r.totalVentas, 0);

        const enriched = baseRows
          .map((row) => {
            if (isSalesRole(row.role)) {
              const isTop = topSellerId === row.userId && row.totalVentas > 0;
              const topPercent = Number(settingsData?.ventas_top_percent ?? 12);
              const regularPercent = Number(settingsData?.ventas_regular_percent ?? 8);
              const rate = (isTop ? topPercent : regularPercent) / 100;
              return {
                ...row,
                displayRole: isTop ? 'Mejor en ventas' : 'Asesor en ventas',
                rate,
                commission: row.totalVentas * rate,
                rule: isTop ? `Mejor en ventas (${topPercent}%)` : `Asesor de ventas (${regularPercent}%)`,
                isTopSeller: isTop
              };
            }

            if (isVentasLiderRole(row.role)) {
              // Líder: % de todas las ventas. El total lo da el servidor a
              // quien cobra sobre todas; si no llega, se usa el del equipo.
              const allSales = Number(commissionData?.all_sales);
              const base = Number.isFinite(allSales) ? allSales : row.totalVentas + salesTeamTotal;
              const liderPercent = Number(settingsData?.ventas_lider_percent ?? 5);
              return {
                ...row,
                displayRole: 'Ventas Lider',
                rate: liderPercent / 100,
                commission: base * (liderPercent / 100),
                rule: `Ventas líder (${liderPercent}% del total de ventas)`,
                isTopSeller: false
              };
            }

            return {
              ...row,
              displayRole: row.role || '—',
              rate: 0,
              commission: 0,
              rule: 'Sin comisión',
              isTopSeller: false
            };
          })
          .sort((a, b) => b.totalVentas - a.totalVentas);

        setRows(enriched);
        setPersonal(null);
      } catch (err) {
        console.error('Error al cargar el panel de rendimiento:', err);
        setError(err.message || 'Error al cargar rendimiento');
      } finally {
        setLoading(false);
      }
    };

    fetchDashboard();
  }, [selectedMonth, selectedYear, viewMode, token, user?.email, role]);

  if (!canViewGlobal && !canViewIndividual) {
    return (
      <div className="container">
        <div className="card" style={{ textAlign: 'center', color: '#dc2626' }}>
          No tienes acceso al panel de rendimiento.
        </div>
      </div>
    );
  }

  if (loading) return <div style={{ textAlign: 'center', padding: '80px 20px', color: '#78716c' }}>Cargando rendimiento...</div>;
  if (error) return <div style={{ textAlign: 'center', padding: '80px 20px', color: '#dc2626' }}>{error}</div>;

  const totalTeamVentas = rows.reduce((sum, row) => sum + row.totalVentas, 0);
  const totalTeamCotizaciones = rows.reduce((sum, row) => sum + row.cotizaciones, 0);
  const totalTeamCommissions = rows.reduce((sum, row) => sum + row.commission, 0);
  const topSeller = rows.find((r) => r.isTopSeller);
  const leaderCommission = rows
    .filter((r) => isVentasLiderRole(r.role))
    .reduce((sum, r) => sum + r.commission, 0);

  return (
    <div style={{ padding: '20px', maxWidth: '1400px', margin: '0 auto' }}>
      <h2 style={{ textAlign: 'center', color: '#dc2626', marginBottom: '8px' }}>
        Panel de Rendimiento
      </h2>
      <p style={{ textAlign: 'center', color: '#78716c', marginBottom: '22px' }}>
        {viewMode === 'global'
          ? 'Vista global del equipo de ventas'
          : (isAlmacenRole ? 'Vista individual de almacén' : 'Vista individual de vendedor')}
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '12px', marginBottom: '20px' }}>
        <select value={selectedMonth} onChange={(e) => setSelectedMonth(Number(e.target.value))} style={{ padding: '10px 16px', fontSize: '1rem', background: '#ffffff', color: '#292524', border: '1px solid #e7e0d8', borderRadius: '8px' }}>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{new Date(0, m - 1).toLocaleString('es-BO', { month: 'long' })}</option>)}
        </select>
        <select value={selectedYear} onChange={(e) => setSelectedYear(Number(e.target.value))} style={{ padding: '10px 16px', fontSize: '1rem', background: '#ffffff', color: '#292524', border: '1px solid #e7e0d8', borderRadius: '8px' }}>
          {[2024, 2025, 2026, 2027].map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>

      {viewMode === 'individual' && personal && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '16px' }}>
            <KpiCard
              label={isAlmacenRole ? 'Pedidos enviados' : 'Ventas del período'}
              value={isAlmacenRole ? String(personal.pedidosEnviados || 0) : formatMoney(personal.totalVentas)}
              accent="#3b82f6"
            />
            <KpiCard
              label={isAlmacenRole ? 'Ventas enviadas' : 'Cotizaciones confirmadas'}
              value={isAlmacenRole ? formatMoney(personal.totalVentas) : String(personal.cotizaciones)}
              accent="#f59e0b"
            />
            <KpiCard label="Comisión" value={formatMoney(personal.comision)} accent="#047857" />
            <KpiCard
              label={isAlmacenRole ? 'Comisión Almacén' : 'Tasa aplicada'}
              value={`${(personal.rate * 100).toFixed(0)}%`}
              hint={isAlmacenRole
                ? `Sobre pedidos enviados${personal.localStore ? ` (${personal.localStore})` : ''}`
                : (personal.isTopSeller ? 'Mejor en ventas actual' : `Tasa asesor de ventas (${Number(commissionSettings?.ventas_regular_percent ?? 8)}%)`)}
              accent={personal.isTopSeller ? '#b45309' : '#57534e'}
            />
          </div>

          <div style={{ background: '#ffffff', border: '1px solid #e7e0d8', borderRadius: '12px', padding: '16px' }}>
            <h3 style={{ marginBottom: '8px', color: '#292524' }}>
              {isAlmacenRole ? 'Detalle de comisión de almacén' : 'Detalle de comisión'}
            </h3>
            <p style={{ color: '#78716c', marginBottom: '8px' }}>
              {commissionInfo?.breakdown?.source || personal.source || 'Comisión calculada para el período seleccionado.'}
            </p>
            {!isAlmacenRole && commissionInfo?.isTopSeller && (
              <div style={{ color: '#b45309', fontWeight: 700 }}>
                Eres quien va mejor en ventas en el período. Se aplica {Number(commissionSettings?.ventas_top_percent ?? 12)}%.
              </div>
            )}
          </div>
        </>
      )}

      {viewMode === 'global' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px', marginBottom: '16px' }}>
            <KpiCard label="Ventas equipo" value={formatMoney(totalTeamVentas)} accent="#3b82f6" />
            <KpiCard label="Cotizaciones confirmadas" value={String(totalTeamCotizaciones)} accent="#f59e0b" />
            <KpiCard label="Comisiones" value={formatMoney(totalTeamCommissions)} accent="#047857" hint="Suma de reglas por rol" />
            <KpiCard label="Mejor en ventas" value={topSeller ? topSeller.vendor : 'Sin datos'} hint={topSeller ? formatMoney(topSeller.totalVentas) : ''} accent="#b45309" />
            {isVentasLider && <KpiCard label="Comisión líder" value={formatMoney(leaderCommission)} hint={`${Number(commissionSettings?.ventas_lider_percent ?? 5)}% del total de ventas`} accent="#22c55e" />}
          </div>

          <div style={{ overflowX: 'auto', background: '#ffffff', border: '1px solid #e7e0d8', borderRadius: '12px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '760px' }}>
              <thead>
                <tr style={{ background: '#ffffff' }}>
                  <th style={{ padding: '12px', textAlign: 'center', width: '60px' }}>#</th>
                  <th style={{ padding: '12px', textAlign: 'left' }}>Vendedor</th>
                  <th style={{ padding: '12px', textAlign: 'left' }}>Rol</th>
                  <th style={{ padding: '12px', textAlign: 'center' }}>Cotiz.</th>
                  <th style={{ padding: '12px', textAlign: 'right' }}>Ventas</th>
                  <th style={{ padding: '12px', textAlign: 'right' }}>Comisión</th>
                  <th style={{ padding: '12px', textAlign: 'left' }}>Regla</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={`${row.userId}-${index}`} style={{ borderBottom: '1px solid #e7e0d8' }}>
                    <td style={{ padding: '12px', textAlign: 'center', color: row.isTopSeller ? '#b45309' : '#78716c' }}>
                      {index + 1}
                    </td>
                    <td style={{ padding: '12px', fontWeight: row.isTopSeller ? 700 : 500 }}>
                      {row.vendor}
                    </td>
                    <td style={{ padding: '12px', color: '#78716c' }}>{row.displayRole || row.role || '—'}</td>
                    <td style={{ padding: '12px', textAlign: 'center' }}>{row.cotizaciones}</td>
                    <td style={{ padding: '12px', textAlign: 'right' }}>{formatMoney(row.totalVentas)}</td>
                    <td style={{ padding: '12px', textAlign: 'right', color: '#047857', fontWeight: 700 }}>
                      {formatMoney(row.commission)}
                    </td>
                    <td style={{ padding: '12px', color: '#78716c' }}>{row.rule}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export default PerformanceDashboard;