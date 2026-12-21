// L'accueil : une nouvelle saison, ou un exemple par ligue (21 décembre 2026).
import { EXEMPLES } from "@/lib/exemples"
import { saisonVide, type Saison } from "@/lib/saison"

export function Accueil({ choisir }: { choisir: (s: Saison) => void }) {
  return (
    <section className="space-y-6" aria-labelledby="accueil">
      <h2 id="accueil" className="text-xl">Par quoi commencer ?</h2>
      <button type="button" onClick={() => choisir(saisonVide())}
        className="block w-full rounded-lg border-2 border-avli-noir p-4 text-left hover:bg-accent">
        <span className="block font-heading text-lg">Nouvelle saison</span>
        {" "}
        <span className="text-sm">Une page vide : vous saisissez vos équipes, vos dates et vos règles.</span>
      </button>
      <section className="space-y-3" aria-labelledby="exemples">
        <h3 id="exemples" className="font-heading text-lg">Partir d'un exemple</h3>
        <p className="text-sm">
          Les équipes et les dates de la saison 2025-2026 de chaque ligue, avec des contraintes tirées au hasard.
        </p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {EXEMPLES.map((e) => (
            <button key={e.id} type="button" onClick={() => choisir(e.saison())}
              className="rounded-lg border-2 border-border p-4 text-left hover:bg-accent">
              <span className="block font-heading text-lg">{e.titre}</span>
              {" "}
              <span className="text-sm">{e.resume}</span>
            </button>
          ))}
        </div>
      </section>
      <p className="text-sm text-muted-foreground">
        Pour reprendre une saison partagée, ouvrez simplement le lien reçu.
      </p>
    </section>
  )
}
