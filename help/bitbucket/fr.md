# Obtenir un jeton Bitbucket Cloud

1. Ouvrez [vos jetons Atlassian](https://id.atlassian.com/manage-profile/security/api-tokens) et choisissez **Create API token with scopes**.
2. Indiquez un nom et une expiration ; sélectionnez **Bitbucket** comme application.
3. Pour lire le tableau, accordez `read:user:bitbucket`, `read:workspace:bitbucket`, `read:repository:bitbucket` et `read:pullrequest:bitbucket`.
4. Générez et copiez le jeton, puis collez-le dans Repo Board. Atlassian ne l'affiche qu'une fois.
5. Pour utiliser Basic, indiquez l’adresse e-mail de votre compte Atlassian lors de la connexion ou du renouvellement du jeton. Laissez ce champ vide pour Bearer. En cas d’erreur 401 avec le jeton seul, essayez avec votre adresse e-mail.

## CI et Bitbucket Pipelines

Repo Board consulte les états CI du commit du PR avec
`read:repository:bitbucket`. Sans états publiés, il indique « Aucune donnée ».
`read:pipeline:bitbucket` permet de consulter les exécutions, étapes et logs de
Bitbucket Pipelines, mais Repo Board ne consulte pas encore ces détails.
Cette autorisation est facultative : elle ne crée pas d’états CI ni de pipeline.

## Autorisations selon l’usage

- **Lecture seule :** les quatre autorisations de l’étape 3 couvrent le profil,
  les espaces, les dépôts, les PR, les branches et les états CI des commits.
- **Supprimer des branches :** conservez les quatre autorisations et ajoutez
  **les deux** : `write:repository:bitbucket` pour supprimer des branches et
  `admin:repository:bitbucket` pour vérifier leurs restrictions.
  Votre utilisateur doit avoir un accès en écriture et administrateur au dépôt.
- Les autorisations du jeton n’étendent pas les droits de l’utilisateur.
  Admin et Write n’incluent pas Read : sélectionnez aussi les droits de lecture.
- Admin est étendu ; ne l’accordez pas pour la lecture seule. Sans accès aux
  restrictions, le tableau fonctionne mais la suppression est bloquée par
  sécurité. Les branches principales et protégées ne peuvent pas être supprimées.
- `delete:repository:bitbucket` n’est pas nécessaire pour les branches ; il
  permet de supprimer des dépôts. Ne l’accordez pas pour cet usage.

Après un changement de droits, générez un nouveau jeton et mettez-le à jour
dans **Comptes**. Voir les [autorisations officielles Atlassian](https://support.atlassian.com/bitbucket-cloud/docs/api-token-permissions/).

Protégez le jeton comme un mot de passe. Consultez le [guide Atlassian](https://support.atlassian.com/bitbucket-cloud/docs/create-an-api-token/) et révoquez-le lorsqu'il n'est plus nécessaire.
