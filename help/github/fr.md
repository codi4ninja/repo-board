# Obtenir un jeton GitHub

1. Ouvrez [la création d'un jeton classique](https://github.com/settings/tokens/new?scopes=repo,read:org&description=Repo%20Board).
2. Donnez-lui un nom, choisissez une expiration et cochez `repo` et `read:org`.
3. Générez et copiez le jeton, puis collez-le dans Repo Board. GitHub ne l'affiche qu'une fois.
4. Si votre organisation utilise le SSO, autorisez-le dans [vos jetons](https://github.com/settings/tokens) avec **Configure SSO**.

Vous pouvez aussi utiliser un [jeton à autorisations fines](https://github.com/settings/personal-access-tokens/new). Choisissez le propriétaire et les dépôts ; accordez la lecture de Metadata, Pull requests, Checks et Commit statuses, ainsi que la lecture et l'écriture de Contents pour supprimer des branches. Administration en lecture seule permet de consulter les protections. Certaines organisations doivent approuver le jeton.

L'autorisation classique `repo` donne un accès étendu à vos dépôts. Protégez le
jeton comme un mot de passe et révoquez-le sur GitHub dès qu'il n'est plus utile.
