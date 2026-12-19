# Obter um token do GitHub

1. Abra [criar um token clássico](https://github.com/settings/tokens/new?scopes=repo,read:org&description=Repo%20Board).
2. Dê-lhe um nome, escolha uma validade e selecione `repo` e `read:org`.
3. Gere e copie o token e cole-o no Repo Board. O GitHub mostra-o apenas uma vez.
4. Se a organização usar SSO, autorize-o em [os seus tokens](https://github.com/settings/tokens) com **Configure SSO**.

Em alternativa, use um [token de permissões granulares](https://github.com/settings/personal-access-tokens/new). Escolha o proprietário e os repositórios; conceda leitura de Metadata, Pull requests, Checks e Commit statuses e leitura e escrita de Contents para eliminar ramos. Administration apenas de leitura permite consultar proteções. Algumas organizações têm de aprovar o token.

A permissão clássica `repo` dá acesso amplo aos seus repositórios. Proteja o
token como uma palavra-passe e revogue-o no GitHub quando deixar de ser necessário.
