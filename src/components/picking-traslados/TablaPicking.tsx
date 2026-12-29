import { Dumbbell, TriangleAlert } from "lucide-react";
import { formatNumber } from "@/lib/format";
import type { GrupoPasillo } from "@/lib/picking-traslados/types";

// Hoja de picking: un renglón por artículo con la cantidad total, agrupado por pasillo (como la hoja PICKING
// del Excel). Los artículos sin ubicación salen con alerta, no se bloquean. `separado` muestra lo confirmado.
// `cortos`: artículos con menos stock que lo pendiente (clave ItemCode|unidad): solo se libera lo que hay.
export default function TablaPicking({ grupos, separado, cortos }: { grupos: GrupoPasillo[]; separado?: Map<string, number>; cortos?: Map<string, { pendiente: number; hay: number }> }) {
  return (
    <div className="pk-grupos">
      {grupos.map((g) => (
        <section key={g.pasillo ?? "sin"} className={`pk-grupo${g.alerta ? " alerta" : ""}`} aria-labelledby={`pasillo-${g.pasillo ?? "sin"}`}>
          <h3 id={`pasillo-${g.pasillo ?? "sin"}`}>
            {g.alerta && <TriangleAlert size={16} aria-hidden="true" />}
            {g.pasillo ? (/^\d+$/.test(g.pasillo) ? `Pasillo ${g.pasillo}` : g.pasillo) : "Sin pasillo"}
            {g.pasillo && !/^\d+$/.test(g.pasillo) ? <small>{g.significado}</small> : null}
            <small>{formatNumber(g.articulos.length)} {g.articulos.length === 1 ? "artículo" : "artículos"}</small>
          </h3>
          <div className="billing-table-scroll" tabIndex={0} role="region" aria-label={`Artículos de ${g.pasillo ?? "sin pasillo"}`}>
            <table className="billing-data-table modulo-tabla pk-tabla">
              <thead>
                <tr>
                  <th scope="col">Artículo</th>
                  <th scope="col" className="num">Cantidad</th>
                  {separado && <th scope="col" className="num">Separado</th>}
                  <th scope="col">Unidad</th>
                  <th scope="col">Solicitudes</th>
                  <th scope="col">Marcas</th>
                </tr>
              </thead>
              <tbody>
                {g.articulos.map((a) => {
                  const clave = `${a.itemCode}|${a.unidad}`;
                  const sep = separado?.get(clave);
                  const corto = cortos?.get(clave);
                  return (
                    <tr key={clave}>
                      <td className="pk-articulo">{a.descripcion || a.itemCode}<small>{a.itemCode}</small></td>
                      <td className="num"><strong>{formatNumber(a.cantidad)}</strong></td>
                      {separado && <td className={`num${sep !== undefined && sep < a.cantidad ? " pk-faltante" : ""}`}>{sep === undefined ? "—" : formatNumber(sep)}</td>}
                      <td>{a.unidad || "—"}</td>
                      <td className="pk-solicitudes">{[...new Set(a.lineas.map((l) => l.solicitudNum))].join(", ")}<small>{[...new Set(a.lineas.map((l) => `${l.desde} → ${l.hacia}`))].join(" · ")}</small></td>
                      <td>
                        <span className="pk-marcas">
                          {a.pesado && <span className="pk-marca pesado"><Dumbbell size={12} aria-hidden="true" /> Pesado</span>}
                          {a.alerta && <span className="pk-marca alerta"><TriangleAlert size={12} aria-hidden="true" /> {a.alerta}</span>}
                          {corto && <span className="pk-marca alerta"><TriangleAlert size={12} aria-hidden="true" /> Sin stock suficiente: pendiente {formatNumber(corto.pendiente)}, hay {formatNumber(corto.hay)}</span>}
                          {!a.pesado && !a.alerta && !corto && <span className="modulo-sin-marca">—</span>}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
