# Política de Cookies da Central Comercial Atual Pet

> **Minuta para validação jurídica.** Este documento descreve o levantamento técnico real da Central em 30/11/2026.

## 1. Resumo

A Central **não usa cookies próprios** e **não usa ferramentas de analytics, publicidade ou rastreamento**. Ela usa o armazenamento local do navegador (Local Storage) apenas para funcionar. Vídeos de treinamento hospedados no YouTube só carregam com a sua autorização.

## 2. Armazenamento estritamente necessário

Não depende de consentimento porque sem ele a Central não funciona.

| Nome | Tipo | Finalidade | Duração |
|---|---|---|---|
| `token` | Local Storage | manter você conectado (credencial de sessão) | até sair ou a sessão expirar (8 horas) |
| `usuario` | Local Storage | nome, perfil e permissões para montar o menu | até sair |
| `atualpet:sidebar:grupos:*` | Local Storage | lembrar quais grupos do menu estão abertos | até limpar o navegador |
| `atualpet:pedidos-atualizados` | Local Storage | avisar outras abas abertas que pedidos mudaram | até limpar o navegador |
| `atualpet:preferencias-privacidade` | Local Storage | guardar a sua escolha sobre conteúdos de terceiros | até alterar ou limpar o navegador |

## 3. Conteúdo de terceiros (opcional)

| Fornecedor | O que faz | Quando carrega |
|---|---|---|
| YouTube (Google) | exibe vídeos de treinamento; pode gravar cookies próprios e coletar dados de uso | somente após você autorizar, no aviso ou no próprio vídeo |

Você pode aceitar, recusar ou mudar a escolha a qualquer momento em **Preferências de privacidade** (rodapé ou Minha conta › Privacidade). Ao recusar, os vídeos não são carregados; o restante da Central continua funcionando.

## 4. Recursos externos necessários

A interface carrega fontes tipográficas do Google Fonts e imagens do Cloudinary. Essas requisições informam o endereço IP ao fornecedor, mas não gravam cookies da Central. [[PENDENTE: AVALIAR HOSPEDAGEM LOCAL DAS FONTES PARA EVITAR A REQUISIÇÃO AO GOOGLE]]

## 5. Como apagar

Você pode limpar o armazenamento local nas configurações do navegador. Isso encerra o acesso na Central e apaga as preferências salvas.

## 6. Contato

[[PENDENTE: E-MAIL DO CANAL DE PRIVACIDADE]]
