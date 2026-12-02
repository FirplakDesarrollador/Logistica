// Estado de carga (manual 7.8): skeleton con la forma final. La primera carga trae ~15.000 líneas de SAP (~2 s).
export default function Cargando() {
  return (
    <div className="modulo-cargando" role="status" aria-label="Cargando la información de abastecimiento">
      <span className="billing-skeleton modulo-sk-titulo" />
      <div className="modulo-sk-tarjetas">{Array.from({ length: 3 }, (_, i) => <span key={i} className="billing-skeleton modulo-sk-tarjeta" />)}</div>
      <span className="billing-skeleton modulo-sk-panel" />
    </div>
  );
}
