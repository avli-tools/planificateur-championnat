# Maquette du planificateur de championnat

Maquette de l'interface web : le calcul est **simulé** et les calendriers
produits sont fictifs. Le parcours et les choix d'ergonomie sont décrits dans
[`docs/web/maquette.md`](../../docs/web/maquette.md).

Publiée par GitHub Actions sur
<https://avli-tools.github.io/planificateur-championnat/maquette/> à chaque
push sur `main` ou sur la branche `prototype-highs`.

## Lancer en local

```bash
docker run --rm -v "$PWD:/w" -w /w -p 5173:5173 --user "$(id -u):$(id -g)" \
  -e HOME=/tmp node:22 sh -c "npm ci && npm run dev -- --host"
```

Puis ouvrir <http://localhost:5173>.
