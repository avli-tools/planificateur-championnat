/// <reference lib="webworker" />
// Worker module du moteur (ADR 003, point 2) : Pyodide, HiGHS et le code Python du
// dépôt, lu au moment de la construction de la page. La saison ne quitte jamais le
// navigateur : jsDelivr ne sert que Pyodide et ses paquets.
import type { Demande } from "./evenements"

const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/"
const SOURCES = import.meta.glob(
  ["../../../../src/planificateur/**/*.py", "!**/cli.py", "!**/cpsat.py", "!**/__main__.py"],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>

type Pyodide = {
  loadPackage(noms: string[]): Promise<void>
  runPython(code: string): unknown
  globals: { set(nom: string, valeur: unknown): void }
  FS: { mkdirTree(chemin: string): void; writeFile(chemin: string, texte: string): void }
}

const envoyer = (m: object) => postMessage(m)

async function demarrer(): Promise<Pyodide> {
  const { loadPyodide } = await import(/* @vite-ignore */ PYODIDE + "pyodide.mjs")
  const py: Pyodide = await loadPyodide({ indexURL: PYODIDE })
  await py.loadPackage(["numpy", "pyyaml", "highspy"])
  for (const [chemin, texte] of Object.entries(SOURCES)) {
    const fichier = "/app/" + chemin.slice(chemin.indexOf("planificateur/"))
    py.FS.mkdirTree(fichier.slice(0, fichier.lastIndexOf("/")))
    py.FS.writeFile(fichier, texte)
  }
  py.runPython("import sys; sys.path.insert(0, '/app'); import json; from planificateur import web")
  return py
}

const moteur = demarrer()
moteur.then(
  () => envoyer({ type: "pret" }),
  (e) => envoyer({ type: "panne", requete: 0, phase: "calcul", message: `Le moteur n'a pas pu être chargé : ${e}` }),
)

onmessage = async ({ data }: MessageEvent<Demande>) => {
  const { requete } = data
  try {
    const py = await moteur
    py.globals.set("_envoyer", (json: string) => envoyer({ ...JSON.parse(json), requete }))
    if (data.type === "check") {
      py.globals.set("_page", data.page)
      py.runPython(`_envoyer(web.to_json({"type": "verification", **web.check(_page)}))`)
    } else if (data.type === "paires") {
      py.globals.set("_texte", data.texte)
      py.runPython(`_envoyer(web.to_json({"type": "paires", **web.previous_pairs(_texte)}))`)
    } else if (data.type === "verifier_calendrier") {
      py.globals.set("_page", data.page)
      py.globals.set("_lignes", data.lignes)
      py.globals.set("_corrige", data.corrige)
      py.runPython(`_envoyer(web.to_json({"type": "calendrier_verifie", **web.check_schedule(_page, _lignes, _corrige)}))`)
    } else {
      py.globals.set("_page", data.page)
      py.globals.set("_duree", data.duree)
      py.runPython(`
_p = json.loads(_page)
_p["duree"] = _duree
web.run(json.dumps(_p), lambda e: _envoyer(web.to_json(e)))
`)
    }
  } catch (e) {
    envoyer({ type: "panne", requete, phase: "calcul", message: String(e) })
  }
}
