# Obter um token do Bitbucket Cloud

1. Abra [os seus tokens Atlassian](https://id.atlassian.com/manage-profile/security/api-tokens) e escolha **Create API token with scopes**.
2. Indique um nome e uma validade; selecione **Bitbucket** como aplicação.
3. Para ler o painel, conceda `read:user:bitbucket`, `read:workspace:bitbucket`, `read:repository:bitbucket` e `read:pullrequest:bitbucket`.
4. Gere e copie o token e cole-o no Repo Board. A Atlassian mostra-o apenas uma vez.
5. Para usar Basic, indique o email da sua conta Atlassian ao ligar ou renovar o token. Deixe o campo vazio para usar Bearer. Se receber um erro 401 apenas com o token, tente com o email.

## CI e Bitbucket Pipelines

O Repo Board consulta os estados de CI do commit do PR com
`read:repository:bitbucket`. Sem estados publicados, mostra «Sem dados».
`read:pipeline:bitbucket` permite consultar execuções, passos e logs do
Bitbucket Pipelines, mas o Repo Board ainda não consulta estes detalhes.
É opcional: adicioná-lo não cria estados de CI nem configura um pipeline.

## Permissões por utilização

- **Só leitura:** as quatro permissões do passo 3 abrangem perfil, espaços,
  repositórios, PR, ramos e estados de CI dos commits.
- **Eliminar ramos:** mantenha as quatro permissões e acrescente **ambas**:
  `write:repository:bitbucket` para eliminar ramos e
  `admin:repository:bitbucket` para verificar as restrições.
  O utilizador deve ter acesso de escrita e de administrador ao repositório.
- As permissões do token não ampliam os direitos do utilizador. Admin e Write
  não incluem Read automaticamente: selecione também as permissões de leitura.
- Admin é amplo; não o conceda apenas para leitura. Sem acesso às restrições,
  o painel funciona, mas a eliminação fica bloqueada por segurança.
  Os ramos principais e protegidos não podem ser eliminados.
- Não precisa de `delete:repository:bitbucket` para ramos; permite eliminar
  repositórios. Não o conceda para esta utilização.

Se alterar permissões, gere um novo token e atualize-o em **Contas**.
Consulte as [permissões oficiais da Atlassian](https://support.atlassian.com/bitbucket-cloud/docs/api-token-permissions/).

Proteja o token como uma palavra-passe. Consulte o [guia da Atlassian](https://support.atlassian.com/bitbucket-cloud/docs/create-an-api-token/) e revogue-o quando deixar de ser necessário.
