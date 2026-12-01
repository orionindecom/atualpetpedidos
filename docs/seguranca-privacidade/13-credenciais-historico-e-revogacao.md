# 13. Credenciais no histórico Git e procedimento de revogação

> Nenhuma credencial de produção foi alterada. As comparações abaixo foram feitas por hash, sem exibir valores e sem usar as credenciais antigas para acessar dados.

## 13.1 Situação encontrada (30/11/2026)

| Item | Situação |
|---|---|
| Repositório `orionindecom/atualpetpedidos` | **Público** no GitHub |
| `backend/.env` versionado | Commit `1185151` (16/06/2026), removido em `31655b6`, mas presente no histórico de todas as branches |
| Conteúdo do `.env` antigo | `PORT`, `MONGO_URI` (usuário `atualpet_admin`, cluster `atualpet-cluster.26ycy4h.mongodb.net`), `JWT_SECRET`, `JWT_EXPIRES_IN` |
| Senha do Mongo vazada × produção (`atualpet-mongo-uri`) | **Mesmo usuário e mesmo cluster**, senha **diferente** |
| JWT vazado × produção (`atualpet-jwt-secret`) | Diferente |
| Gitleaks (regras padrão + `.gitleaks.toml`) em todas as refs | 2 achados reais: as duas linhas acima. Os demais eram valores fictícios de teste |
| Pacotes de deploy (`gs://run-sources-atualpet-b2b-southamerica-east1`) | 14 de 16 arquivos `.zip` contêm `.env` (deploys anteriores a 19/11/2026). Bucket privado, sem `allUsers` |
| Imagens no Artifact Registry (`cloud-run-source-deploy`) | Revisões até `00016-kfb` foram construídas com `.env` embutido (privadas) |
| Tags | Nenhuma |
| Build do frontend (`dist/`) | Não versionado; usa só `VITE_API_URL` (público) |
| `.gitignore` / `backend/.gcloudignore` | Ignoram `.env` e `.env.*` desde 19/11/2026 |

**Conclusão técnica:** um usuário do Atlas tem uma única senha; como a atual é diferente da vazada, a senha vazada não deve autenticar. Ainda assim:
- o **nome do usuário**, o **cluster** e o fato de o usuário ter perfil administrativo (`atlasAdmin`) estão públicos;
- não há como provar, só pelo código, que a senha antiga nunca foi usada entre junho e a troca;
- os pacotes privados de deploy contêm um `.env` com credenciais que **podem** ser as atuais.

## 13.2 Procedimento de revogação e rotação (executar somente com sua autorização)

Ordem pensada para não derrubar a produção:

1. **Auditoria (somente leitura)** — Atlas › Project › *Database Access History* e *Activity Feed*: procurar acessos do usuário `atualpet_admin` de IPs desconhecidos desde 16/06/2026. Conferir *Network Access* (lista de IPs liberados; `0.0.0.0/0` aumenta o risco).
2. **Novo usuário com privilégio mínimo** — Atlas › Database Access › *Add New Database User*: nome novo (ex.: `central_api_2026_12`), senha gerada pelo Atlas, papel `readWrite` **somente** no banco `atualpet` (não `atlasAdmin`).
3. **Novo segredo** — Secret Manager › `atualpet-mongo-uri` › *Nova versão* com a URI do novo usuário (colar no console, nunca no chat ou terminal compartilhado).
4. **Publicar revisão do Cloud Run** apontando para `atualpet-mongo-uri:latest`, sem tráfego; validar `/health/ready` e login; promover.
5. **Revogar o usuário antigo** — Atlas › Database Access › `atualpet_admin` › *Delete* (após 24 h estáveis com o novo usuário).
6. **Rotacionar o JWT_SECRET** (opcional, recomendado): nova versão de `atualpet-jwt-secret` e nova revisão. Efeito: todos os usuários precisam entrar novamente.
7. **Cloudinary** — gerar novo par de chaves no console da Cloudinary, atualizar `atualpet-cloudinary-api-key`/`-secret`, publicar, revogar o par antigo.
8. **Limpar artefatos privados** — apagar do bucket `run-sources-…` os 14 `.zip` com `.env` e as imagens antigas do Artifact Registry (manter só as revisões necessárias para rollback, depois de reconstruí-las sem `.env`). A revisão `00016-kfb`, citada como ponto de rollback, tem `.env` embutido: substituir o ponto de rollback antes de apagá-la.
9. **Histórico do GitHub** (decisão sua) — a rotação já neutraliza o vazamento. Reescrever o histórico (`git filter-repo --path backend/.env --invert-paths` + force push) remove o arquivo das referências, mas forks/clones e caches podem manter cópias; exige avisar quem tem clones e reabrir PRs. Alternativa: tornar o repositório **privado** (não apaga o que já foi copiado).

## 13.3 Prevenção implementada

- `.gitleaks.toml` com regras para URI do Mongo, `JWT_SECRET`, chave da Resend, Cloudinary e chave do 2FA.
- Hook `.githooks/pre-commit` (`git config core.hooksPath .githooks`) com `scripts/verificar-segredos.mjs`: bloqueia `.env`, chaves privadas, arquivos de conta de serviço e padrões de segredo, mesmo sem o Gitleaks instalado.
- Workflow `.github/workflows/gitleaks.yml`: varre os commits de cada pull request e de cada envio à `main` (binário oficial com verificação de checksum; sem acesso a segredos).
- Recomendado: ativar *Secret scanning* e *Push protection* em GitHub › Settings › Code security (gratuitos em repositórios públicos).
