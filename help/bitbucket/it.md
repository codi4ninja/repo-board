# Ottenere un token Bitbucket Cloud

1. Apri [i tuoi token Atlassian](https://id.atlassian.com/manage-profile/security/api-tokens) e scegli **Create API token with scopes**.
2. Inserisci un nome e una scadenza; seleziona **Bitbucket** come applicazione.
3. Per leggere la bacheca, concedi `read:user:bitbucket`, `read:workspace:bitbucket`, `read:repository:bitbucket` e `read:pullrequest:bitbucket`.
4. Genera e copia il token, quindi incollalo in Repo Board. Atlassian lo mostra una sola volta.
5. Per usare Basic, inserisci l’email del tuo account Atlassian quando ti connetti o rinnovi il token. Lascia il campo vuoto per Bearer. Se ricevi un errore 401 con il solo token, prova con l’email.

## CI e Bitbucket Pipelines

Repo Board legge gli stati CI del commit del PR con
`read:repository:bitbucket`. Se non ci sono stati pubblicati, mostra «Nessun dato».
`read:pipeline:bitbucket` permette di consultare esecuzioni, passaggi e log di
Bitbucket Pipelines, ma Repo Board non consulta ancora questi dettagli.
È facoltativo: aggiungerlo non crea stati CI né configura una pipeline.

## Permessi in base all’uso

- **Sola lettura:** i quattro permessi del passo 3 coprono profilo, spazi,
  repository, PR, branch e stati CI dei commit.
- **Eliminare branch:** conserva i quattro permessi e aggiungi **entrambi**:
  `write:repository:bitbucket` per eliminare branch e
  `admin:repository:bitbucket` per verificarne le restrizioni.
  L’utente deve avere accesso in scrittura e amministrativo al repository.
- I permessi del token non ampliano i diritti dell’utente. Admin e Write non
  includono automaticamente Read: seleziona separatamente i permessi di lettura.
- Admin è ampio; non concederlo per la sola lettura. Senza accesso alle
  restrizioni la bacheca funziona, ma l’eliminazione è bloccata per sicurezza.
  I branch principali e protetti non possono essere eliminati.
- `delete:repository:bitbucket` non serve per i branch; permette di eliminare
  repository. Non concederlo per questo uso.

Se cambi i permessi, genera un nuovo token e aggiornalo in **Account**.
Consulta i [permessi ufficiali Atlassian](https://support.atlassian.com/bitbucket-cloud/docs/api-token-permissions/).

Proteggi il token come una password. Consulta la [guida Atlassian](https://support.atlassian.com/bitbucket-cloud/docs/create-an-api-token/) e revocalo quando non serve più.
