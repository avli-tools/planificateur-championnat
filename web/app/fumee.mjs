// Test de fumée du moteur dans Pyodide, sous Node (ADR 003, point 16) : les mêmes
// fichiers Python que le worker, la saison de test de base, un calcul complet.
// Lancement : node fumee.mjs (depuis web/app).
import { readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { loadPyodide } from "pyodide"

const depot = path.resolve(import.meta.dirname, "../..")
const source = path.join(depot, "src/planificateur")
const EXCLUS = new Set(["cli.py", "cpsat.py", "__main__.py"]) // comme le glob du worker

const py = await loadPyodide()
await py.loadPackage(["numpy", "pyyaml", "highspy"])
const copier = (dossier, cible) => {
  py.FS.mkdirTree(cible)
  for (const nom of readdirSync(dossier)) {
    const chemin = path.join(dossier, nom)
    if (statSync(chemin).isDirectory()) {
      if (nom !== "__pycache__") copier(chemin, `${cible}/${nom}`)
    } else if (nom.endsWith(".py") && !EXCLUS.has(nom)) py.FS.writeFile(`${cible}/${nom}`, readFileSync(chemin, "utf8"))
  }
}
copier(source, "/app/planificateur")

const evenements = []
py.globals.set("_envoyer", (json) => evenements.push(JSON.parse(json)))
py.globals.set("_page", readFileSync(path.join(depot, "tests/pages/base.json"), "utf8"))
py.runPython(`
import sys
sys.path.insert(0, "/app")
from planificateur import web
assert "ortools" not in sys.modules
web.run(_page, lambda e: _envoyer(web.to_json(e)), seconds=5)
assert "ortools" not in sys.modules
`)
const types = evenements.map((e) => e.type)
const fin = evenements.at(-1)
if (fin?.type !== "fin" || !["optimal", "faisable"].includes(fin.statut) || !types.includes("calendrier")) {
  console.error("Échec du test de fumée :", types.join(", "), JSON.stringify(fin))
  process.exit(1)
}
console.log(`Test de fumée réussi : ${types.length} événements, statut ${fin.statut}.`)
