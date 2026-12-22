# sweet-dea-app

App web da Sweet Déa (Confeitaria & Escola).

- `apps-script/`: código do app no Google Apps Script (loja, painel da Déa, Instagram, Cardápio e Cursos).
- `docs/`: páginas do GitHub Pages que dão um endereço curto para o app.

## Links

- Loja (endereço curto): https://jeffersonfalbuquerque.github.io/sweet-dea-app/
- Painel da Déa (endereço curto): https://jeffersonfalbuquerque.github.io/sweet-dea-app/painel/
- Loja (endereço direto do Apps Script): https://script.google.com/macros/s/AKfycbwY5epVZRB2NHp1QMAP16hFfwSL_rv1D_rnBxn-CtEN27N0oX6WwEKu-9zVlLPiC0Fs/exec
- Painel (endereço direto do Apps Script): https://script.google.com/macros/s/AKfycby_OcvixDekYrNUCFts9Xq1xOd8Cf2R9z5c0x6MLMzie0GqhS_Q_eJcAAEe6w776NWhHw/exec?painel

## Como atualizar o app

1. Edite o código no Apps Script (projeto "Sweet Déa App") e salve.
2. Em Implantar → Gerenciar implantações, escolha a implantação, clique em editar, selecione "Nova versão" e depois Implantar.
3. Os endereços acima continuam válidos, porque a URL da implantação não muda ao publicar uma nova versão.
4. Copie os arquivos de `apps-script/` para cá e faça commit.

Se a URL de uma implantação mudar (por exemplo, ao criar uma nova), atualize `docs/index.html`, `docs/painel/index.html`, este README e `apps-script/index.html` (link "Área da Déa").

Nada de senha, e-mail de acesso ou token fica neste repositório. A lista de quem pode entrar no painel fica na planilha, no menu "Sweet Déa App" → "Quem pode entrar no painel".
