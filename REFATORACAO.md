# Refatoração multicliente — checklist

Branch: `refatoracao-multicliente`. Objetivo: um único sistema, com dados e identidade de cada cliente na aba **Config**.

## Feito nesta branch (`apps-script/Codigo.gs`)

- [x] Textos de marca lidos da Config (`nome`) em títulos, mensagens, e-mails, toasts e menu.
- [x] Novas chaves na Config: `fuso`, `cor_primaria`, `cor_secundaria`, `cor_fundo`, `cor_texto`, `id_instagram`, `pasta_referencias_id`, `email_cliente`.
- [x] Fuso lido da Config (`tz_()`) e usado nos gatilhos (antes fixo em `America/Fortaleza`).
- [x] Sem IDs, telefones ou URLs fixos: ID do Instagram, pasta de referências, pasta de backups e URL do painel saem do código.
- [x] Administração: o dono (`PAINEL_OWNER`, guardado nas propriedades do script) é sempre administrador; o cliente tem um único e-mail (`email_cliente`). O cliente não consegue remover o dono.
- [x] `migrarConfig()`: acrescenta as chaves novas em planilhas já existentes, sem apagar nada.
- [x] Instagram: a conta é escolhida pelo `instagram` da Config, não mais por regex "sweet".

## Pendente

### Interface (HTML)
- [ ] `index.html`: aplicar `cor_primaria`, `cor_secundaria`, `cor_fundo` e `cor_texto` como variáveis CSS, injetadas pelo servidor.
- [ ] `index.html`: remover o texto "Déa", "Sweet Déa" e "Aprenda com a Déa" (12 ocorrências).
- [ ] `Painel.html`: remover "Oi, Déa!", "Aqui é a Déa" e "painel da Déa" (8 ocorrências); usar `marca_()` e a Config.
- [ ] `Cursos.html`: mensagens de WhatsApp com "Déa" (2 ocorrências).
- [ ] `Instagram.html`: link fixo `@sweetdeaoficial`; ler da Config.
- [ ] `Cardapio.html`, `Cursos.html`, `Instagram.html`: CSS com cores fixas → variáveis da Config.

### Código (`Codigo.gs`)
- [ ] Mensagens de WhatsApp com "Déa" restantes (ex.: textos de confirmação de pedido/inscrição) → `marca_()` ou texto neutro.
- [ ] Comentários de cabeçalho ainda citam a Sweet Déa (não afeta o funcionamento).
- [ ] Modelo de sistema único: `ss_()` hoje usa uma única planilha (`SS_ID`). Criar o registro de clientes (planilha mestra → planilha de cada cliente).
- [ ] Instagram por cliente via OAuth (hoje o token é colado no menu).
- [ ] Pagamento como módulo com adaptadores: PagSeguro, Mercado Pago, Stone. O fluxo Make/PagBank vira o primeiro adaptador.

### Testes
- [ ] Testes de lógica (cálculo de insumos, vagas, status, validação) fora do Apps Script.
- [ ] Smoke test de onboarding: Config completa, abas, Instagram conectado, pagamento respondendo, e-mail enviado.
- [ ] GitHub Actions rodando os testes a cada alteração.

### Migração da planilha da Sweet Déa
1. Rodar `migrarConfig()` (menu "Gerenciar app > Atualizar Config (migração)").
2. Preencher `id_instagram` e `pasta_referencias_id` com os valores atuais do projeto (não ficam mais no código).
3. Conferir `email_cliente`, que recebe o e-mail antigo da lista do painel.
4. Testar o painel com a conta da Déa antes de publicar.

### Documentação
- [ ] Atualizar `apps-script/README.md` (o item "Revisar os arquivos HTML" já está feito; os arquivos estão no repositório).
- [ ] Guia de onboarding de novo cliente (checklist de 1 dia).
