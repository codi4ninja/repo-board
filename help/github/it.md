# Ottenere un token GitHub

1. Apri [crea un token classico](https://github.com/settings/tokens/new?scopes=repo,read:org&description=Repo%20Board).
2. Assegna un nome, scegli una scadenza e seleziona `repo` e `read:org`.
3. Genera e copia il token, quindi incollalo in Repo Board. GitHub lo mostra una sola volta.
4. Se l'organizzazione usa SSO, autorizzalo in [i tuoi token](https://github.com/settings/tokens) con **Configure SSO**.

In alternativa usa un [token con autorizzazioni granulari](https://github.com/settings/personal-access-tokens/new). Scegli il proprietario e i repository; concedi la lettura di Metadata, Pull requests, Checks e Commit statuses e lettura e scrittura di Contents per eliminare i branch. Administration in sola lettura permette di consultare le protezioni. Alcune organizzazioni devono approvare il token.

L'autorizzazione classica `repo` concede ampio accesso ai repository. Proteggi
il token come una password e revocalo su GitHub quando non serve più.
