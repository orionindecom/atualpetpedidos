# 15. Revisão de segurança das prévias (preview) da Vercel

Escopo: o que acontece ao enviar a branch e abrir o Pull Request. Revisão feita pelo código e pelas configurações não secretas do Cloud Run; o painel da Vercel não está acessível nesta sessão.

## O que o push dispara

| Evento | Efeito |
|---|---|
| Push da branch `feat/security-privacy-lgpd` | A Vercel (integração Git) pode gerar um **deploy de prévia** do frontend. Produção só é publicada a partir da `main` |
| Pull Request | O bot da Vercel comenta a URL da prévia no PR. Como o repositório é **público**, a URL fica visível |
| Workflow `.github/workflows/gitleaks.yml` | Varre os commits do PR. Não usa segredos, não publica nada |
| Cloud Run | Nenhum gatilho automático encontrado (sem Cloud Build triggers); a publicação é manual |

## Análise

- **Segredos no bundle:** o frontend só lê `VITE_API_URL` e `import.meta.env.DEV`. Nenhuma chave (Resend, Mongo, JWT, Cloudinary, 2FA) existe no frontend; todas ficam no Secret Manager do backend.
- **Acesso da prévia à API de produção:** a API de produção só aceita CORS de `https://centralatualpet.com.br`, `https://www.centralatualpet.com.br` e `https://atualpetpedidos.vercel.app`. Uma prévia (`*-git-*.vercel.app` ou URL aleatória) é recusada pelo navegador, então **não consegue usar a API de produção** pelo navegador. Efeito colateral: a prévia não funciona para login (esperado).
- **Variáveis de ambiente "Preview" na Vercel:** se houver alguma além de `VITE_API_URL`, ela iria para o bundle público. Conferir no painel.
- **Prévia pública:** com o repositório público, qualquer pessoa vê a URL. Recomendado manter **Deployment Protection → Vercel Authentication** ligado para prévias (padrão em projetos novos).
- **Workflow do GitHub em PR de fork:** usa `pull_request` (sem segredos), permissão `contents: read`.

## Recomendações (painel da Vercel — ação sua)

1. Settings › Deployment Protection: **Vercel Authentication** em *Standard Protection* (protege prévias).
2. Settings › Environment Variables: garantir que **Preview** tenha somente `VITE_API_URL` (de preferência apontando para uma API de homologação, nunca segredos).
3. Settings › Git: confirmar que *Production Branch* é `main`.
4. Opcional: *Ignored Build Step* para não gerar prévias de branches de segurança.
