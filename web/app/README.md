# Planificateur de championnat : la page web

La page calcule le calendrier dans le navigateur : Pyodide fait tourner le code
Python de `src/planificateur` avec le solveur HiGHS, dans un worker. La saison
ne quitte jamais l'ordinateur ; jsDelivr ne sert que Pyodide et ses paquets.
L'architecture est décrite dans
[`docs/conception/adr-003-version-web.md`](../../docs/conception/adr-003-version-web.md),
le parcours dans [`docs/web/maquette.md`](../../docs/web/maquette.md).

Publiée par GitHub Actions sur
<https://avli-tools.github.io/planificateur-championnat/> à chaque push sur
`main` ou sur la branche `prototype-highs`. L'ancienne adresse `/maquette/`
redirige vers elle.

## Lancer en local

Depuis la racine du dépôt : le worker lit le code Python de `src/`.

```bash
docker run --rm -v "$PWD:/repo" -w /repo/web/app -p 127.0.0.1:5173:5173 \
  --user "$(id -u):$(id -g)" -e HOME=/tmp node:22 \
  sh -c "npm ci && npm run dev -- --host"
```

Puis ouvrir <http://localhost:5173>.

## Tests

```bash
docker run --rm -v "$PWD:/repo" -w /repo/web/app --user "$(id -u):$(id -g)" \
  -e HOME=/tmp node:22 npx vitest run
```
