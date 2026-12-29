// Señales de tráfico automático en un país: varios visitantes, casi todos sin
// origen y desde computadora, y casi ninguno avanza en el pedido. Es solo una
// etiqueta para Estadísticas: no bloquea ni descuenta a nadie.
export const looksAutomated = (c = {}) => c.visitors >= 5
  && c.direct / c.visitors >= 0.8 && c.desktop / c.visitors >= 0.8 && c.engaged / c.visitors <= 0.05;
