# Folio — Edição Pessoal RSS

Agregador de notícias **mobile-first (PWA)** estilo Google News pessoal com **fontes RSS definidas por você**, agrupamento automático de cobertura multi-fonte, algoritmo de relevância por perfil e visual editorial **Paper White** / **Paper Black** (incluindo **Modo E-Ink**).

Feito para uso pessoal com **custo zero** no plano gratuito do **Cloudflare Workers**.

## Recursos

- **Algoritmo de relevância transparente (`IDX 0–99`)**:
  - **Agrupamento de histórias (clustering)**: identifica quando múltiplas fontes cobrem o mesmo assunto em 48h e agrupa sob a manchete principal (`Coberto por N fontes`).
  - **Decaimento por novidade**: curva configurável por meia-vida da notícia.
  - **Peso por fonte**: Baixo, Normal ou Alto para cada feed.
  - **Personalização por perfil**: palavras prioritárias (`+`), palavras silenciadas (`-`) e afinidade aprendida com leituras, salvos e avaliações (`↑` / `↓`).
  - **Transparência**: toque em qualquer notícia para ver exatamente por que o algoritmo a destacou.
- **Múltiplos perfis locais**: cada perfil tem suas próprias fontes, interesses, histórico, salvos e sliders do algoritmo — salvo localmente no dispositivo (zero login, zero banco pago).
- **Proxy RSS/Atom sem CORS + Auto-descoberta**: cole a URL de qualquer site para descobrir o feed automaticamente; cache de 10 min na borda do Cloudflare.
- **Paper White, Paper Black & Modo E-Ink**: alternância instantânea de tema e modo texto puro sem imagens/animações.
- **OPML & Backup JSON**: importe/exporte fontes em OPML 2.0 ou faça backup completo dos perfis em JSON.

## Como publicar de graça no Cloudflare Workers

### Opção 1 — Conectar este repositório no painel do Cloudflare (recomendado)
1. Acesse **Cloudflare Dashboard → Workers & Pages → Create → Import a repository**.
2. Selecione este repositório (`folio-rss`).
3. Configure:
   - **Build command**: `npm run bundle`
   - **Deploy command**: `npx wrangler deploy`
4. Clique em **Save and Deploy** — em menos de 1 minuto você terá sua URL HTTPS (`https://folio-rss.<seu-subdominio>.workers.dev`) para instalar na tela inicial do celular.

### Opção 2 — Via terminal local
```bash
npm install
npx wrangler login
npm run deploy
```

## Desenvolvimento local
```bash
npm install
npm run dev
```
Acesse `http://localhost:8787`.
