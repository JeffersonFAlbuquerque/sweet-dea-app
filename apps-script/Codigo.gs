/**
 * SWEET DÉA • App Oficial (Confeitaria & Escola) — v1.0
 * Google Apps Script vinculado a uma Planilha Google.
 *
 * A planilha é o "painel de controle":
 *   Config        → dados gerais (WhatsApp, prazo, logo, recado do topo...)
 *   Cardapio      → produtos que aparecem no app
 *   MonteSeuBolo  → tamanhos, massas, recheios e coberturas do "Bolo do seu jeito"
 *   Cursos        → turmas abertas (vagas são controladas automaticamente)
 *   Pedidos       → cada encomenda feita no app cai aqui (com status)
 *   Inscricoes    → cada pré-inscrição em curso cai aqui (com status)
 */

const ABAS = {
  CONFIG: 'Config',
  CARDAPIO: 'Cardapio',
  BOLO: 'MonteSeuBolo',
  CURSOS: 'Cursos',
  PEDIDOS: 'Pedidos',
  INSCRICOES: 'Inscricoes'
};
const STATUS_PEDIDO = ['Novo', 'Confirmado', 'Em produção', 'Pronto', 'Entregue', 'Cancelado'];
const STATUS_INSCRICAO = ['Pré-inscrita', 'Confirmada (pago)', 'Cancelada'];
const CACHE_KEY = 'dados_app_v1';
const FUSO_PADRAO = 'America/Sao_Paulo';

/* ============================== APP WEB ============================== */

function doGet(e) {
  if (e && e.parameter && e.parameter.painel !== undefined) return painelPagina_();
  if (e && e.parameter && e.parameter.instagram !== undefined) {
    // Só o feed do Instagram (para incorporar no Google Sites)
    return HtmlService.createHtmlOutputFromFile('Instagram')
      .setTitle(marca_() + ' • Instagram')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  if (e && e.parameter && e.parameter.cursos !== undefined) {
    // Só os cursos (para incorporar no Google Sites)
    return HtmlService.createHtmlOutputFromFile('Cursos')
      .setTitle(marca_() + ' • Cursos')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  if (e && e.parameter && e.parameter.cardapio !== undefined) {
    // Só o cardápio (para incorporar no Google Sites)
    return HtmlService.createHtmlOutputFromFile('Cardapio')
      .setTitle(marca_() + ' • Bolos e doces')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle(marca_() + ' • Confeitaria & Escola')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL); // permite incorporar no Google Sites
}

/** Tudo que o app precisa para montar as telas. */
function getDados() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(CACHE_KEY);
  if (hit) return JSON.parse(hit);

  const cfg = config_();
  const cardapio = tabela_(ABAS.CARDAPIO).filter(ativo_).map(function (r) {
    return {
      categoria: s_(r.categoria) || 'Outros',
      nome: s_(r.nome),
      descricao: s_(r.descricao),
      preco: num_(r.preco),
      unidade: s_(r.unidade),
      foto: img_(r.foto_url),
      opcoes: opcoesProd_(r.opcoes),
      fotosOpcoes: fotosOpcoes_(r.fotos_opcoes),
      destaque: norm_(r.destaque) === 'sim'
    };
  }).filter(function (p) { return p.nome; });

  const opcoes = tabela_(ABAS.BOLO).filter(ativo_).map(function (r) {
    return { tipo: s_(r.tipo), opcao: s_(r.opcao), preco: num_(r.preco_adicional) };
  }).filter(function (o) { return o.tipo && o.opcao; });

  const ocupadas = vagasOcupadas_();
  const cursos = tabela_(ABAS.CURSOS).filter(ativo_).filter(function (r) { return !feito_(r); }).map(function (r) {
    const vagas = num_(r.vagas);
    const usadas = ocupadas[s_(r.nome)] || 0;
    return {
      nome: s_(r.nome),
      modalidade: s_(r.modalidade),
      data: s_(r.data),
      horario: s_(r.horario),
      local: s_(r.local),
      preco: num_(r.preco),
      descricao: s_(r.descricao),
      foto: img_(r.foto_url),
      link: /^https:\/\//.test(s_(r.link)) ? s_(r.link) : '',
      vagas: vagas,
      restantes: vagas == null ? null : Math.max(0, vagas - usadas)
    };
  }).filter(function (c) { return c.nome; });

  const dados = {
    config: {
      nome: cfg.nome || 'Minha marca',
      slogan: cfg.slogan || '',
      whatsapp: soNumeros_(cfg.whatsapp),
      prazoHoras: num_(cfg.prazo_horas) || 24,
      instagram: s_(cfg.instagram).replace('@', ''),
      cidade: cfg.cidade || '',
      endereco: cfg.endereco_retirada || '',
      horario: cfg.horario || '',
      taxaEntrega: cfg.taxa_entrega || '',
      pagamento: (cfg.formas_pagamento || 'Pix, Cartão, Dinheiro').split(',').map(function (x) { return x.trim(); }).filter(String),
      logo: img_(cfg.logo_url),
      capa: img_(cfg.capa_url),
      aviso: cfg.aviso || ''
    },
    cardapio: cardapio,
    opcoes: opcoes,
    cursos: cursos
  };
  cache.put(CACHE_KEY, JSON.stringify(dados), 600); // 10 min
  return dados;
}

/** Recebe a encomenda do app, valida, grava na aba Pedidos e avisa por e-mail. */
function criarPedido(p) {
  const cfg = config_();
  p = p || {};
  const nome = s_(p.nome, 80);
  const whats = soNumeros_(p.whatsapp);
  if (!nome || whats.length < 10) throw new Error('Preencha seu nome e um WhatsApp com DDD.');
  if (!Array.isArray(p.itens) || !p.itens.length) throw new Error('Sua sacola está vazia.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.data || '')) throw new Error('Escolha a data da encomenda.');
  const hora = /^\d{2}:\d{2}$/.test(p.horario || '') ? p.horario : '12:00';

  const prazo = num_(cfg.prazo_horas) || 24;
  const quando = new Date(p.data + 'T' + hora + ':00');
  if (isNaN(quando.getTime())) throw new Error('Data inválida.');
  if (quando.getTime() - Date.now() < prazo * 3600 * 1000) {
    throw new Error('As encomendas precisam de no mínimo ' + prazo + 'h de antecedência. Escolha outra data ou chame a gente no WhatsApp.');
  }

  const tipoEntrega = p.tipoEntrega === 'Entrega' ? 'Entrega' : 'Retirada';
  const endereco = s_(p.endereco, 250);
  if (tipoEntrega === 'Entrega' && !endereco) throw new Error('Informe o endereço de entrega.');

  const montado = montarItens_(p.itens);
  const obs = s_(p.observacoes, 500);
  const pagamento = s_(p.pagamento, 40);

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let id;
  try {
    const sh = ss_().getSheetByName(ABAS.PEDIDOS);
    id = 'P' + String(sh.getLastRow()).padStart(4, '0');
    sh.appendRow([
      id, new Date(), 'Novo', seguro_(nome), "'" + whats, quando, "'" + hora, tipoEntrega,
      seguro_(endereco), seguro_(montado.linhas.join('\n')),
      montado.total, montado.consulta ? 'Tem itens sob consulta' : '',
      seguro_(pagamento), seguro_(obs)
    ]);
  } finally {
    lock.releaseLock();
  }

  const dataBR = Utilities.formatDate(quando, tz_(), 'dd/MM/yyyy');
  const totalTxt = brl_(montado.total) + (montado.consulta ? ' + itens sob consulta' : '');
  const msg = [
    'Olá, ' + marca_() + '! 🍰 Acabei de fazer o pedido *' + id + '* pelo app.',
    '',
    '*Nome:* ' + nome,
    '*Para:* ' + dataBR + ' às ' + hora + ' (' + tipoEntrega + ')',
    tipoEntrega === 'Entrega' ? '*Endereço:* ' + endereco : null,
    '',
    '*Itens:*',
    montado.linhas.map(function (l) { return '• ' + l; }).join('\n'),
    '',
    '*Total estimado:* ' + totalTxt,
    pagamento ? '*Pagamento:* ' + pagamento : null,
    obs ? '*Obs.:* ' + obs : null,
    '',
    'Aguardo a confirmação! 💛'
  ].filter(function (x) { return x !== null; }).join('\n');

  avisar_(cfg, '🍰 Novo pedido ' + id + ' — ' + nome + ' (' + dataBR + ')',
    msg + '\n\nWhatsApp do cliente: https://wa.me/' + whats + '\nPlanilha: ' + ss_().getUrl());

  return { id: id, total: montado.total, consulta: montado.consulta, whatsappUrl: wa_(cfg.whatsapp, msg) };
}

/** Pré-inscrição em curso: confere vagas, grava em Inscricoes e avisa. */
function inscreverCurso(d) {
  const cfg = config_();
  d = d || {};
  const nome = s_(d.nome, 80);
  const whats = soNumeros_(d.whatsapp);
  const email = s_(d.email, 120);
  if (!nome || whats.length < 10) throw new Error('Preencha seu nome e um WhatsApp com DDD.');

  const curso = tabela_(ABAS.CURSOS).filter(ativo_).filter(function (r) { return !feito_(r); }).filter(function (c) { return s_(c.nome) === s_(d.curso); })[0];
  if (!curso) throw new Error('Esse curso não está mais disponível.');

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let id;
  try {
    const vagas = num_(curso.vagas);
    const usadas = vagasOcupadas_()[s_(curso.nome)] || 0;
    if (vagas != null && usadas >= vagas) throw new Error('Poxa, as vagas dessa turma acabaram! Chame no WhatsApp para entrar na lista de espera.');
    const sh = ss_().getSheetByName(ABAS.INSCRICOES);
    id = 'C' + String(sh.getLastRow()).padStart(4, '0');
    sh.appendRow([id, new Date(), 'Pré-inscrita', seguro_(s_(curso.nome)), s_(curso.data), seguro_(nome), "'" + whats, seguro_(email), seguro_(s_(d.observacoes, 300))]);
  } finally {
    lock.releaseLock();
  }
  CacheService.getScriptCache().remove(CACHE_KEY); // atualiza vagas restantes

  const msg = [
    'Olá! 🎓 Fiz minha pré-inscrição *' + id + '* pelo app.',
    '',
    '*Curso:* ' + s_(curso.nome),
    curso.data ? '*Data:* ' + dataBR_(s_(curso.data)) + (curso.horario ? ' • ' + s_(curso.horario) : '') : null,
    '*Nome:* ' + nome,
    '',
    'Como faço para garantir minha vaga?'
  ].filter(function (x) { return x !== null; }).join('\n');

  avisar_(cfg, '🎓 Nova inscrição ' + id + ' — ' + s_(curso.nome),
    msg + '\n\nWhatsApp da aluna: https://wa.me/' + whats + (email ? '\nE-mail: ' + email : '') + '\nPlanilha: ' + ss_().getUrl());

  return { id: id, whatsappUrl: wa_(cfg.whatsapp, msg) };
}

/* ============================== INSTAGRAM ============================== */
const IG_CACHE = 'ig_posts_v1';
const IG_CAMPOS = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp';

/** Últimas postagens do Instagram (fica 1h em cache). Sem token conectado, devolve lista vazia. */
function getInstagram() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(IG_CACHE);
  if (hit) return JSON.parse(hit);
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('IG_TOKEN');
  if (!token) return [];
  const modo = props.getProperty('IG_MODO') || 'ig';
  const url = modo === 'fb'
    ? 'https://graph.facebook.com/' + props.getProperty('IG_USER_ID') + '/media?fields=' + IG_CAMPOS + '&limit=12&access_token=' + encodeURIComponent(token)
    : 'https://graph.instagram.com/me/media?fields=' + IG_CAMPOS + '&limit=12&access_token=' + encodeURIComponent(token);
  try {
    const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) { console.warn('Instagram: ' + r.getContentText()); return []; }
    const posts = (JSON.parse(r.getContentText()).data || []).map(function (m) {
      return {
        imagem: m.media_type === 'VIDEO' ? (m.thumbnail_url || '') : (m.media_url || ''),
        link: m.permalink || '',
        legenda: s_(m.caption, 140),
        video: m.media_type === 'VIDEO',
        album: m.media_type === 'CAROUSEL_ALBUM'
      };
    }).filter(function (p) { return p.imagem && p.link; });
    cache.put(IG_CACHE, JSON.stringify(posts), 3600);
    return posts;
  } catch (e) {
    console.warn('Instagram: ' + e);
    return [];
  }
}

/** Descobre se o token é do Instagram (graph.instagram.com) ou do Facebook (graph.facebook.com). */
function igDetectar_(token) {
  const t = encodeURIComponent(token);
  const op = { muteHttpExceptions: true };
  const tenta_ = function (url) {
    try { return UrlFetchApp.fetch(url, op); } catch (e) { return { getResponseCode: function () { return 0; }, getContentText: function () { return String(e); } }; }
  };
  const a = tenta_('https://graph.instagram.com/me?fields=username&access_token=' + t);
  if (a.getResponseCode() === 200) return { modo: 'ig', id: '', username: JSON.parse(a.getContentText()).username };
  const campos = encodeURIComponent('name,instagram_business_account{id,username}');
  const b = tenta_('https://graph.facebook.com/me/accounts?fields=' + campos + '&access_token=' + t);
  if (b.getResponseCode() === 200) {
    const contas = (JSON.parse(b.getContentText()).data || []).filter(function (p) { return p.instagram_business_account; })
      .map(function (p) { return p.instagram_business_account; });
    const alvo = s_(config_().instagram).toLowerCase();
    const certa = contas.filter(function (c) { return s_(c.username).toLowerCase() === alvo; })[0] || contas[0];
    if (certa) return { modo: 'fb', id: certa.id, username: certa.username };
  }
  const idConhecido = s_(config_().id_instagram);
  const c = idConhecido
    ? tenta_('https://graph.facebook.com/' + idConhecido + '?fields=id,username&access_token=' + t)
    : { getResponseCode: function () { return 0; }, getContentText: function () { return 'id_instagram não configurado na Config'; } };
  if (c.getResponseCode() === 200) {
    const d = JSON.parse(c.getContentText());
    return { modo: 'fb', id: d.id || idConhecido, username: d.username || s_(config_().instagram) };
  }
  return { erro: a.getContentText().slice(0, 160) + '\n' + b.getContentText().slice(0, 160) + '\n' + c.getContentText().slice(0, 160) };
}

/** Testa o token, guarda em segredo e agenda a renovação automática. */
function igConectar_(token) {
  const info = igDetectar_(token);
  if (info.erro) return { erro: info.erro };
  PropertiesService.getScriptProperties().setProperties({
    IG_TOKEN: token, IG_MODO: info.modo, IG_USER_ID: info.id || '', IG_USERNAME: info.username || ''
  });
  CacheService.getScriptCache().remove(IG_CACHE);
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'renovarTokenInstagram') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('renovarTokenInstagram').timeBased().everyDays(7).create();
  return { ok: true, username: info.username, total: getInstagram().length };
}

/** Menu da planilha: cola o token e conecta. */
function configurarInstagram() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Conectar Instagram', 'Cole aqui o token de acesso do Instagram (gerado no painel de desenvolvedor da Meta):', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const token = r.getResponseText().trim();
  if (!token) return;
  const res = igConectar_(token);
  if (res.erro) {
    ui.alert('Esse token não funcionou. Confira se copiou ele inteiro e tente de novo.\n\n' + res.erro);
    return;
  }
  ui.alert('Instagram conectado: @' + res.username + ' ✅\n\n' + res.total + ' postagens encontradas. Elas já aparecem no app.');
}

/** Roda sozinho 1x por semana: renova o token do Instagram e avisa por e-mail se a conexão cair. */
function renovarTokenInstagram() {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('IG_TOKEN');
  if (!token) return;
  let ok = true, detalhe = '';
  if ((props.getProperty('IG_MODO') || 'ig') === 'ig') {
    const r = UrlFetchApp.fetch('https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=' + encodeURIComponent(token), { muteHttpExceptions: true });
    if (r.getResponseCode() === 200) {
      const novo = JSON.parse(r.getContentText()).access_token;
      if (novo) props.setProperty('IG_TOKEN', novo);
    } else { ok = false; detalhe = r.getContentText(); }
  } else {
    const r = UrlFetchApp.fetch('https://graph.facebook.com/' + props.getProperty('IG_USER_ID') + '?fields=username&access_token=' + encodeURIComponent(token), { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) { ok = false; detalhe = r.getContentText(); }
  }
  if (!ok) {
    avisar_(config_(), '⚠️ ' + marca_() + ': reconectar o Instagram',
      'A conexão do app com o Instagram parou de funcionar. Gere um novo token no painel da Meta e use o menu "Gerenciar app > Conectar Instagram" na planilha.\n\n' + detalhe);
  }
}

/* ======================= REGRAS DE PREÇO (servidor) ======================= */

function montarItens_(itens) {
  const cardapio = tabela_(ABAS.CARDAPIO).filter(ativo_);
  const opcoes = tabela_(ABAS.BOLO).filter(ativo_);
  const acharOp = function (tipo, nome) {
    return opcoes.filter(function (o) { return norm_(o.tipo) === norm_(tipo) && s_(o.opcao) === s_(nome); })[0];
  };
  let total = 0, consulta = false;
  const linhas = [];

  itens.slice(0, 40).forEach(function (it) {
    const qtd = Math.max(1, Math.min(99, parseInt(it.qtd, 10) || 1));
    let preco, desc;

    if (it.tipo === 'bolo') {
      const tam = acharOp('Tamanho', it.tamanho);
      if (!tam) throw new Error('Escolha o tamanho do bolo.');
      preco = num_(tam.preco_adicional);
      const partes = [];
      [['Sabor', [it.massa]], ['Recheio', it.recheios || []], ['Decoração', [it.cobertura]], ['Topo', [it.topo]]].forEach(function (par) {
        const nomes = (par[1] || []).filter(Boolean).slice(0, 3);
        if (!nomes.length) return;
        const ops = nomes.map(function (n) {
          const o = acharOp(par[0], n);
          if (!o) throw new Error('Opção indisponível: ' + n);
          return o;
        });
        ops.forEach(function (o) {
          const v = num_(o.preco_adicional);
          if (v && preco != null) preco += v;
        });
        partes.push(({ Massa: 'Sabor', Cobertura: 'Decoração', Topo: 'Topo de bolo' }[par[0]] || par[0]) + ': ' + ops.map(function (o) { return s_(o.opcao); }).join(' + '));
      });
      desc = 'Bolo de festa — ' + s_(tam.opcao) + (partes.length ? ' | ' + partes.join(' | ') : '') +
        (/^https:\/\/drive\.google\.com\/file\/d\/[\w-]+\/view$/.test(s_(it.ref)) ? ' | Foto de referência: ' + s_(it.ref) : '');
    } else {
      const prod = cardapio.filter(function (c) { return s_(c.nome) === s_(it.nome); })[0];
      if (!prod) throw new Error('O item "' + s_(it.nome) + '" não está mais disponível.');
      const opsP = opcoesProd_(prod.opcoes);
      if (opsP.length) {
        const escolhida = opsP.filter(function (o) { return norm_(o.nome) === norm_(it.opcao); })[0];
        if (!escolhida) throw new Error('Escolha o tamanho de "' + s_(prod.nome) + '".');
        preco = escolhida.preco;
        desc = s_(prod.nome) + ' (' + escolhida.nome + ')';
      } else {
        preco = num_(prod.preco);
        desc = s_(prod.nome) + (prod.unidade ? ' (' + s_(prod.unidade) + ')' : '');
      }
    }

    if (preco == null) consulta = true; else total += preco * qtd;
    linhas.push(qtd + 'x ' + desc + (preco == null ? ' — sob consulta' : ' — ' + brl_(preco * qtd)));
  });
  return { linhas: linhas, total: total, consulta: consulta };
}

/* ============================ PLANILHA / MENU ============================ */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Gerenciar app')
    .addItem('1) Configurar planilha (primeira vez)', 'setup')
    .addItem('Atualizar o app agora', 'limparCache')
    .addItem('Encomendas dos próximos 3 dias', 'agendaProximosDias')
    .addSeparator()
    .addItem('Conectar Instagram', 'configurarInstagram')
    .addItem('Acesso do cliente ao painel', 'configurarPainel')
    .addItem('Atualizar Config (migração)', 'migrarConfig')
    .addToUi();
}

/** Qualquer edição na planilha atualiza o app na hora. */
function onEdit() {
  CacheService.getScriptCache().remove(CACHE_KEY);
}

function limparCache() {
  CacheService.getScriptCache().remove(CACHE_KEY);
  SpreadsheetApp.getActive().toast('Pronto! O app já mostra as informações novas.', marca_(), 4);
}

/** Mostra num pop-up o que precisa ser produzido nos próximos 3 dias. */
function agendaProximosDias() {
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const limite = new Date(hoje.getTime() + 3 * 86400000);
  const lista = tabela_(ABAS.PEDIDOS, true).filter(function (r) {
    return r.data_entrega instanceof Date && r.data_entrega >= hoje && r.data_entrega < limite && r.status !== 'Cancelado' && r.status !== 'Entregue';
  }).sort(function (a, b) { return a.data_entrega - b.data_entrega; });

  const html = lista.length ? lista.map(function (r) {
    return '<div style="margin:0 0 14px;padding:10px;border-left:4px solid #F25160;background:#F6F1EA">' +
      '<b>' + Utilities.formatDate(r.data_entrega, tz_(), 'EEE dd/MM') + ' • ' + esc_(r.horario) + '</b> — ' + esc_(r.nome) +
      ' <small>(' + esc_(r.id) + ' • ' + esc_(r.status) + ' • ' + esc_(r.tipo_entrega) + ')</small><br>' +
      esc_(r.itens).replace(/\n/g, '<br>') + '</div>';
  }).join('') : '<p>Nenhuma encomenda para os próximos 3 dias. 😊</p>';

  SpreadsheetApp.getUi().showModalDialog(
    HtmlService.createHtmlOutput('<div style="font-family:Arial;color:#674C32">' + html + '</div>').setWidth(520).setHeight(480),
    'Encomendas dos próximos 3 dias');
}

/** Cria as abas com cabeçalhos e exemplos. Não apaga nada que já exista. */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty('SS_ID', ss.getId());
  PropertiesService.getScriptProperties().setProperty('PAINEL_OWNER', s_(Session.getEffectiveUser().getEmail()).toLowerCase());
  ss.setSpreadsheetTimeZone(FUSO_PADRAO);

  criarAba_(ss, ABAS.CONFIG, ['chave', 'valor', 'para que serve'], [
    ['nome', 'Minha marca', 'Nome da marca (aparece no topo e nas mensagens)'],
    ['slogan', '', 'Frase da tela inicial'],
    ['whatsapp', '', 'Só números: 55 + DDD + número'],
    ['email_aviso', Session.getEffectiveUser().getEmail(), 'Quem recebe aviso de pedido/inscrição (separe vários por vírgula)'],
    ['prazo_horas', 24, 'Antecedência mínima das encomendas, em horas'],
    ['instagram', '', 'Usuário do Instagram, sem @ (obrigatório para o app)'],
    ['cidade', '', 'Ex.: Natal, RN'],
    ['endereco_retirada', '', 'Aparece para quem escolhe "Retirada"'],
    ['horario', '', 'Ex.: Ter a Sáb, 9h às 18h'],
    ['taxa_entrega', '', 'Valor ou texto (ex.: "a partir de R$ 10"). Vazio = "a combinar"'],
    ['formas_pagamento', 'Pix, Cartão, Dinheiro', 'Separadas por vírgula'],
    ['logo_url', '', 'Link da imagem do logo (pode ser link de compartilhamento do Google Drive)'],
    ['capa_url', '', 'Foto grande da tela inicial (link do Drive ou da web)'],
    ['aviso', '', 'Recado no topo do app (ex.: "Agenda de dezembro aberta!"). Vazio = sem recado'],
    ['fuso', FUSO_PADRAO, 'Fuso horário (ex.: America/Sao_Paulo, America/Fortaleza)'],
    ['cor_primaria', '#F25160', 'Cor principal (botões e destaques)'],
    ['cor_secundaria', '#674C32', 'Cor de textos e detalhes'],
    ['cor_fundo', '#F6F1EA', 'Cor de fundo das telas'],
    ['cor_texto', '#674C32', 'Cor do texto principal'],
    ['id_instagram', '', 'ID numérico da conta do Instagram (preenchido na conexão)'],
    ['pasta_referencias_id', '', 'ID da pasta do Drive onde ficam as referências enviadas pelo site'],
    ['email_cliente', '', 'E-mail Google do cliente com acesso ao painel (acesso único)']
  ], [140, 300, 460]);

  criarAba_(ss, ABAS.CARDAPIO, ['ativo', 'categoria', 'nome', 'descricao', 'preco', 'unidade', 'foto_url', 'destaque'], [
    ['SIM', 'Bolos de festa', 'Bolo de festa decorado', 'Texturizado, com flores naturais ou pintado à mão. Tamanho, sabor e decoração combinados com a equipe.', '', '', '', 'SIM'],
    ['SIM', 'Bolos do dia a dia', 'Bolo caseiro do dia', 'Aquele bolo fofinho para o café da tarde.', '', 'unidade', '', ''],
    ['SIM', 'Monte você mesmo', 'Carrinho "Monte seu bolo"', 'Carrinho para festas e eventos: cada convidado monta o próprio bolo.', '', '', '', 'SIM'],
    ['SIM', 'Docinhos', 'Suspiros', '', '', '', '', ''],
    ['SIM', 'Docinhos', 'Madeleines', '', '', '', '', ''],
    ['SIM', 'Docinhos', 'Brownie', '', '', 'unidade', '', 'SIM'],
    ['SIM', 'Cookies', 'Cookie tradicional', '', '', 'unidade', '', ''],
    ['SIM', 'Cookies', 'Cookie red velvet', '', '', 'unidade', '', ''],
    ['SIM', 'Cookies', 'Cookie de Nutella', '', '', 'unidade', '', ''],
    ['SIM', 'Cookies', 'Cookie de Oreo', '', '', 'unidade', '', ''],
    ['SIM', 'Cookies', 'Cookie Chocoduo', '', '', 'unidade', '', ''],
    ['SIM', 'Cookies', 'Cookie de limão siciliano', '', '', 'unidade', '', ''],
    ['SIM', 'Cookies', 'Cookie Prestígio', '', '', 'unidade', '', ''],
    ['SIM', 'Cookies', 'Cookie Kinder Bueno', '', '', 'unidade', '', ''],
    ['SIM', 'Cookies', 'Cookie café com Ninho', '', '', 'unidade', '', ''],
    ['SIM', 'Cookies', 'Cookie nozes com doce de leite', '', '', 'unidade', '', ''],
    ['SIM', 'Cookies', 'Cookie de pistache', '', '', 'unidade', '', '']
  ], [60, 140, 220, 380, 80, 90, 260, 80]);

  criarAba_(ss, ABAS.BOLO, ['ativo', 'tipo', 'opcao', 'preco_adicional'], [
    ['SIM', 'Tamanho', 'P • até 10 fatias', ''],
    ['SIM', 'Tamanho', 'M • até 20 fatias', ''],
    ['SIM', 'Tamanho', 'G • até 30 fatias', ''],
    ['SIM', 'Massa', 'Baunilha', ''],
    ['SIM', 'Massa', 'Chocolate', ''],
    ['SIM', 'Recheio', 'Brigadeiro', ''],
    ['SIM', 'Recheio', 'Ninho', ''],
    ['SIM', 'Recheio', 'Doce de leite', ''],
    ['SIM', 'Cobertura', 'Chantininho', ''],
    ['SIM', 'Cobertura', 'Ganache', '']
  ], [60, 110, 220, 130]);

  const em15 = new Date(Date.now() + 15 * 86400000);
  criarAba_(ss, ABAS.CURSOS, ['ativo', 'nome', 'modalidade', 'data', 'horario', 'local', 'vagas', 'preco', 'descricao', 'foto_url'], [
    ['SIM', 'Curso exemplo — edite esta linha', 'Presencial', em15, '14h às 18h', 'ELOI', 10, '', 'Conte aqui o que a aluna vai aprender e levar para casa.', '']
  ], [60, 240, 100, 100, 110, 140, 60, 80, 380, 240]);
  ss.getSheetByName(ABAS.CURSOS).getRange('D2:D').setNumberFormat('dd/MM/yyyy');

  criarAba_(ss, ABAS.PEDIDOS, ['id', 'criado_em', 'status', 'nome', 'whatsapp', 'data_entrega', 'horario', 'tipo_entrega', 'endereco', 'itens', 'total_estimado', 'alerta', 'pagamento', 'observacoes'], [],
    [70, 130, 110, 160, 120, 100, 70, 90, 220, 380, 100, 150, 100, 260]);
  const shP = ss.getSheetByName(ABAS.PEDIDOS);
  shP.getRange('B2:B').setNumberFormat('dd/MM/yyyy HH:mm');
  shP.getRange('F2:F').setNumberFormat('dd/MM/yyyy');
  shP.getRange('K2:K').setNumberFormat('R$ #,##0.00');
  shP.getRange('J2:J').setWrap(true);
  validarLista_(shP.getRange('C2:C'), STATUS_PEDIDO);
  colorirStatus_(shP, 'C2:C1000');

  criarAba_(ss, ABAS.INSCRICOES, ['id', 'criado_em', 'status', 'curso', 'data_curso', 'nome', 'whatsapp', 'email', 'observacoes'], [],
    [70, 130, 140, 240, 100, 160, 120, 200, 260]);
  const shI = ss.getSheetByName(ABAS.INSCRICOES);
  shI.getRange('B2:B').setNumberFormat('dd/MM/yyyy HH:mm');
  validarLista_(shI.getRange('C2:C'), STATUS_INSCRICAO);

  [ABAS.CARDAPIO, ABAS.BOLO, ABAS.CURSOS].forEach(function (n) {
    validarLista_(ss.getSheetByName(n).getRange('A2:A'), ['SIM', 'NÃO']);
  });
  validarLista_(ss.getSheetByName(ABAS.CARDAPIO).getRange('H2:H'), ['SIM', '']);
  validarLista_(ss.getSheetByName(ABAS.BOLO).getRange('B2:B'), ['Tamanho', 'Massa', 'Recheio', 'Cobertura']);

  const padrao = ss.getSheetByName('Página1') || ss.getSheetByName('Sheet1');
  if (padrao && padrao.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(padrao);

  CacheService.getScriptCache().remove(CACHE_KEY);
  const aviso = 'Planilha pronta! 🎉 Agora preencha os preços no Cardapio e no MonteSeuBolo, ajuste a aba Config e publique o app.';
  try { SpreadsheetApp.getUi().alert(aviso); } catch (e) { ss.toast(aviso, marca_(), 8); console.log(aviso); }
}

/* ============================== PAINEL DA DÉA ============================== */
/*
 * Página privada em  <endereço do app>?painel
 * Só entra quem está logado no Google E está na lista de e-mails autorizados
 * (menu da planilha: "Quem pode entrar no painel").
 * Precisa de uma 2ª implantação com "Executar como: usuário que acessa".
 */

const PNL_ABAS = { cardapio: ABAS.CARDAPIO, bolo: ABAS.BOLO, cursos: ABAS.CURSOS, config: ABAS.CONFIG };

function emailAtivo_() {
  try { return s_(Session.getActiveUser().getEmail()).toLowerCase(); } catch (e) { return ''; }
}
/** Dono do app (você): sempre administrador, guardado fora da planilha para o cliente não conseguir remover. */
function donoPainel_() { return s_(PropertiesService.getScriptProperties().getProperty('PAINEL_OWNER')).toLowerCase(); }

/** Administradores: o dono + o acesso único do cliente (aba Config > email_cliente). */
function adminsPainel_() {
  const cliente = s_(config_().email_cliente).toLowerCase();
  return [donoPainel_(), cliente].filter(function (e) { return !!e; });
}
function ehAdmin_(email) { return !!email && adminsPainel_().indexOf(email) >= 0; }
function exigirAdmin_() { if (!ehAdmin_(emailAtivo_())) throw new Error('Acesso negado.'); }

function painelPagina_() {
  const email = emailAtivo_();
  if (!ehAdmin_(email)) {
    const msg = email
      ? 'A conta <b>' + esc_(email) + '</b> não tem acesso ao painel.<br>Entre com a conta autorizada pela ' + esc_(marca_()) + '.'
      : 'Esta área é restrita à equipe de ' + esc_(marca_()) + '.';
    return HtmlService.createHtmlOutput(
      '<div style="font-family:Arial,sans-serif;max-width:420px;margin:14vh auto;padding:28px;text-align:center;color:#674C32;background:#F6F1EA;border-radius:18px">' +
      '<div style="font-size:42px">🔒</div><h2 style="margin:8px 0">Área restrita</h2><p>' + msg + '</p></div>')
      .setTitle(marca_() + ' • Painel').addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  const t = HtmlService.createTemplateFromFile('Painel');
  t.email = email;
  t.urlApp = ScriptApp.getService().getUrl();
  return t.evaluate().setTitle(marca_() + ' • Painel').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Menu da planilha: define o acesso único do cliente ao painel. O seu acesso não muda. */
function configurarPainel() {
  const ui = SpreadsheetApp.getUi();
  const atual = s_(config_().email_cliente) || '(ninguém)';
  const r = ui.prompt('Acesso do cliente ao painel',
    'Digite o e-mail Google do cliente (acesso único).\nAtual: ' + atual + '\n\nO seu acesso de administrador continua sempre ativo.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const email = s_(r.getResponseText()).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { ui.alert('E-mail inválido. Nada foi alterado.'); return; }
  if (email === donoPainel_()) { ui.alert('Esse e-mail já é o administrador. Use o e-mail do cliente.'); return; }
  cfgSet_('email_cliente', email);
  ui.alert('Pronto! Acesso do cliente: ' + email + '\nSeu acesso de administrador continua ativo.');
}

/** Grava (ou cria) uma chave na aba Config. */
function cfgSet_(chave, valor) {
  const sh = ss_().getSheetByName(ABAS.CONFIG);
  const n = sh.getLastRow();
  const chaves = n > 1 ? sh.getRange(2, 1, n - 1, 1).getValues() : [];
  for (let i = 0; i < chaves.length; i++) {
    if (norm_(chaves[i][0]) === norm_(chave)) { sh.getRange(i + 2, 2).setValue(valor); return; }
  }
  sh.appendRow([chave, valor, '']);
  _marcaCache = null; _fusoCache = null;
}

/**
 * Migração de planilhas já existentes: acrescenta as chaves novas na Config (sem apagar nada),
 * define o dono do painel e, se ainda não houver, move o e-mail autorizado antigo para email_cliente.
 * Rode uma vez pelo editor do Apps Script ou pelo menu.
 */
function migrarConfig() {
  const sh = ss_().getSheetByName(ABAS.CONFIG);
  const existentes = {};
  const n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 1, n - 1, 1).getValues().forEach(function (l) { existentes[norm_(l[0])] = true; });
  const novas = [
    ['fuso', FUSO_PADRAO, 'Fuso horário'],
    ['cor_primaria', '#F25160', 'Cor principal'],
    ['cor_secundaria', '#674C32', 'Cor de textos e detalhes'],
    ['cor_fundo', '#F6F1EA', 'Cor de fundo'],
    ['cor_texto', '#674C32', 'Cor do texto principal'],
    ['id_instagram', '', 'ID numérico da conta do Instagram'],
    ['pasta_referencias_id', '', 'ID da pasta de referências no Drive'],
    ['email_cliente', '', 'E-mail Google do cliente (acesso único ao painel)']
  ].filter(function (l) { return !existentes[norm_(l[0])]; });
  novas.forEach(function (l) { sh.appendRow(l); });

  const props = PropertiesService.getScriptProperties();
  if (!donoPainel_()) props.setProperty('PAINEL_OWNER', s_(Session.getEffectiveUser().getEmail()).toLowerCase());
  if (!s_(config_().email_cliente)) {
    const antigos = s_(props.getProperty('PAINEL_EMAILS')).toLowerCase().split(/[,;\s]+/).filter(function (e) { return e && e !== donoPainel_(); });
    if (antigos.length) cfgSet_('email_cliente', antigos[0]);
  }
  _marcaCache = null; _fusoCache = null;
  return 'Config atualizada: ' + novas.length + ' chave(s) acrescentada(s).';
}
/* ---- leitura ---- */

function fmt_(h, x) {
  if (x instanceof Date) {
    if (h === 'criado_em') return Utilities.formatDate(x, tz_(), 'yyyy-MM-dd HH:mm');
    return x.getFullYear() < 1901 ? Utilities.formatDate(x, tz_(), 'HH:mm') : Utilities.formatDate(x, tz_(), 'yyyy-MM-dd');
  }
  return x == null ? '' : String(x);
}

/** Lê uma aba mantendo o número da linha: {hn: cabeçalhos normalizados, rows: [{l, v:[...]}]} */
function linhas_(nome) {
  const sh = ss_().getSheetByName(nome);
  if (!sh || sh.getLastRow() < 1) return { hn: [], rows: [] };
  const v = sh.getDataRange().getValues();
  const hn = v.shift().map(function (h) { return norm_(h).replace(/\s+/g, '_'); });
  const rows = [];
  v.forEach(function (l, i) {
    if (l.join('') === '') return;
    rows.push({ l: i + 2, v: l.map(function (x, j) { return fmt_(hn[j], x); }) });
  });
  return { hn: hn, rows: rows };
}
function objs_(nome) {
  const t = linhas_(nome);
  return t.rows.map(function (r) {
    const o = { _l: r.l };
    t.hn.forEach(function (h, j) { o[h] = r.v[j]; });
    return o;
  });
}

/** Tudo que a tela inicial do painel precisa, numa chamada só. */
function pnl_painel() {
  exigirAdmin_();
  const p = PropertiesService.getScriptProperties();
  return {
    pedidos: objs_(ABAS.PEDIDOS),
    inscricoes: objs_(ABAS.INSCRICOES),
    cursos: objs_(ABAS.CURSOS).map(function (c) { return { nome: c.nome, vagas: c.vagas, ativo: c.ativo }; }),
    statusPedido: STATUS_PEDIDO,
    statusInscricao: STATUS_INSCRICAO,
    instagram: { conectado: !!p.getProperty('IG_TOKEN'), usuario: p.getProperty('IG_USERNAME') || '' },
    quando: Utilities.formatDate(new Date(), tz_(), 'HH:mm')
  };
}

function pnl_ler(chave) {
  exigirAdmin_();
  const aba = PNL_ABAS[chave];
  if (!aba) throw new Error('Aba inválida.');
  return linhas_(aba);
}

/* ---- gravação ---- */

function colIdx_(sh, nomeNorm) {
  const cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return norm_(h).replace(/\s+/g, '_'); });
  return cab.indexOf(nomeNorm) + 1;
}

function atualizarLinha_(aba, l, prefixoId, campos, regras) {
  l = Number(l);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = ss_().getSheetByName(aba);
    if (!(l >= 2 && l <= sh.getLastRow())) throw new Error('Linha inválida.');
    if (s_(sh.getRange(l, 1).getValue()).charAt(0) !== prefixoId) throw new Error('Linha inválida.');
    Object.keys(campos || {}).forEach(function (k) {
      const regra = regras[k];
      const c = regra ? colIdx_(sh, k) : 0;
      if (!c) return;
      let val = campos[k];
      if (Array.isArray(regra)) { if (regra.indexOf(val) < 0) throw new Error('Valor inválido.'); }
      else if (regra === 'num') { val = num_(val); if (val == null) val = ''; }
      sh.getRange(l, c).setValue(val);
    });
  } finally {
    lock.releaseLock();
  }
  CacheService.getScriptCache().remove(CACHE_KEY);
  return true;
}

function pnl_setPedido(l, campos) {
  exigirAdmin_();
  return atualizarLinha_(ABAS.PEDIDOS, l, 'P', campos, { status: STATUS_PEDIDO, total_estimado: 'num' });
}
function pnl_setInscricao(l, campos) {
  exigirAdmin_();
  return atualizarLinha_(ABAS.INSCRICOES, l, 'C', campos, { status: STATUS_INSCRICAO });
}

function converte_(chave, h, v) {
  v = s_(v);
  if (h === 'preco' || h === 'preco_adicional' || h === 'vagas') { const n = num_(v); return n == null ? '' : n; }
  if (chave === 'cursos' && h === 'data') {
    const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : '';
  }
  if (h === 'ativo') return /^n/i.test(norm_(v)) ? 'NÃO' : 'SIM';
  if (h === 'destaque') return /^s/i.test(norm_(v)) ? 'SIM' : '';
  return seguro_(v);
}

/** Salva uma linha do Cardápio / Monte seu bolo / Cursos (l = 0 cria nova) ou o valor de uma Config. */
function pnl_salvar(chave, l, vals) {
  exigirAdmin_();
  const aba = PNL_ABAS[chave];
  if (!aba) throw new Error('Aba inválida.');
  vals = vals || {};
  l = Number(l) || 0;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let linha;
  try {
    const sh = ss_().getSheetByName(aba);
    const hn = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return norm_(h).replace(/\s+/g, '_'); });
    if (chave === 'config') {
      if (!(l >= 2 && l <= sh.getLastRow())) throw new Error('Linha inválida.');
      sh.getRange(l, hn.indexOf('valor') + 1).setValue(seguro_(vals.valor));
      linha = l;
    } else {
      const novo = l === 0;
      if (!novo && !(l >= 2 && l <= sh.getLastRow())) throw new Error('Linha inválida.');
      linha = novo ? Math.max(sh.getLastRow(), 1) + 1 : l;
      if (chave === 'cursos' && vals.grupo_link !== undefined && hn.indexOf('grupo_link') < 0) { sh.insertColumnAfter(hn.length); sh.getRange(1, hn.length + 1).setValue('grupo_link'); hn.push('grupo_link'); }
      const atual = novo ? hn.map(function () { return ''; }) : sh.getRange(linha, 1, 1, hn.length).getValues()[0];
      const nova = hn.map(function (h, j) { return (h in vals) ? converte_(chave, h, vals[h]) : atual[j]; });
      sh.getRange(linha, 1, 1, hn.length).setValues([nova]);
    }
  } finally {
    lock.releaseLock();
  }
  CacheService.getScriptCache().remove(CACHE_KEY);
  return linha;
}

function pnl_conectarInstagram(token) {
  exigirAdmin_();
  token = s_(token);
  if (!token) throw new Error('Cole o token.');
  const r = igConectar_(token);
  if (r.erro) throw new Error('Esse token não funcionou. Confira se copiou ele inteiro.');
  return { usuario: r.username, total: r.total };
}

/* ============================== AUXILIARES ============================== */

function ss_() {
  const id = PropertiesService.getScriptProperties().getProperty('SS_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

let _fusoCache = null;
let _marcaCache = null;

/** Fuso do cliente (aba Config > fuso). Lê direto da planilha para não entrar em loop com config_(). */
function tz_() {
  if (_fusoCache) return _fusoCache;
  let f = '';
  try {
    const sh = ss_().getSheetByName(ABAS.CONFIG);
    const n = sh ? sh.getLastRow() : 0;
    if (n > 1) sh.getRange(2, 1, n - 1, 2).getValues().forEach(function (l) { if (norm_(l[0]) === 'fuso') f = s_(l[1]); });
  } catch (e) { /* usa o padrão */ }
  _fusoCache = f || FUSO_PADRAO;
  return _fusoCache;
}

/** Nome da marca do cliente (aba Config > nome). */
function marca_() {
  if (!_marcaCache) _marcaCache = s_(config_().nome) || 'Minha marca';
  return _marcaCache;
}

/** Endereço do painel deste app (o próprio endereço publicado + ?painel). */
function painelUrl_() { return ScriptApp.getService().getUrl() + '?painel'; }

/** Pasta de referências do cliente (aba Config > pasta_referencias_id). */
function pastaReferencias_() {
  const id = s_(config_().pasta_referencias_id);
  if (!id) throw new Error('Configure a pasta de referências (pasta_referencias_id) na aba Config.');
  return id;
}

/** Lê uma aba como lista de objetos {cabecalho: valor}. Datas viram texto (exceto se manterDatas). */
function tabela_(nome, manterDatas) {
  const sh = ss_().getSheetByName(nome);
  if (!sh || sh.getLastRow() < 2) return [];
  const v = sh.getDataRange().getValues();
  const cab = v.shift().map(function (h) { return norm_(h).replace(/\s+/g, '_'); });
  return v.filter(function (l) { return l.join('') !== ''; }).map(function (l) {
    const o = {};
    cab.forEach(function (h, i) {
      let x = l[i];
      if (x instanceof Date && !manterDatas) {
        x = x.getFullYear() < 1901 ? Utilities.formatDate(x, tz_(), 'HH:mm') : Utilities.formatDate(x, tz_(), 'yyyy-MM-dd');
      }
      o[h] = x;
    });
    return o;
  });
}

function config_() {
  const o = {};
  tabela_(ABAS.CONFIG).forEach(function (r) { if (r.chave) o[norm_(r.chave)] = s_(r.valor); });
  return o;
}

function vagasOcupadas_() {
  const m = {};
  tabela_(ABAS.INSCRICOES).forEach(function (r) {
    if (r.status === 'Cancelada') return;
    const k = s_(r.curso);
    m[k] = (m[k] || 0) + 1;
  });
  return m;
}

function criarAba_(ss, nome, cab, linhas, larguras) {
  let sh = ss.getSheetByName(nome);
  if (!sh) sh = ss.insertSheet(nome);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, cab.length).setValues([cab]);
    if (linhas.length) sh.getRange(2, 1, linhas.length, cab.length).setValues(linhas);
  }
  sh.getRange(1, 1, 1, cab.length)
    .setBackground('#F25160').setFontColor('#FFFFFF').setFontWeight('bold');
  sh.setFrozenRows(1);
  (larguras || []).forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  return sh;
}

function validarLista_(range, lista) {
  range.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(lista, true).setAllowInvalid(true).build());
}

function colorirStatus_(sh, a1) {
  const r = sh.getRange(a1);
  const cores = { 'Novo': '#F9D8D6', 'Confirmado': '#FFF2CC', 'Em produção': '#FCE5CD', 'Pronto': '#D9EAD3', 'Entregue': '#D8D0C5', 'Cancelado': '#EEEEEE' };
  const regras = Object.keys(cores).map(function (k) {
    return SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(k).setBackground(cores[k]).setRanges([r]).build();
  });
  sh.setConditionalFormatRules(regras);
}

function avisar_(cfg, assunto, corpo) {
  const para = s_(cfg.email_aviso);
  if (!para) return;
  try { MailApp.sendEmail(para, assunto, corpo); } catch (e) { console.warn('E-mail não enviado: ' + e); }
}

function wa_(numero, msg) { return 'https://wa.me/' + soNumeros_(numero) + '?text=' + encodeURIComponent(msg); }

/** Converte link de compartilhamento do Drive em link de imagem direta. */
function img_(url) {
  url = s_(url);
  if (!url) return '';
  const m = url.match(/\/d\/([\w-]{20,})/) || url.match(/[?&]id=([\w-]{20,})/);
  if (/drive\.google\.com|docs\.google\.com/.test(url) && m) return 'https://lh3.googleusercontent.com/d/' + m[1];
  return /^https:\/\//.test(url) ? url : '';
}

function s_(v, max) { const t = String(v == null ? '' : v).trim(); return max ? t.slice(0, max) : t; }
function num_(v) {
  if (v === '' || v == null) return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return isNaN(n) ? null : n;
}
function norm_(v) { return s_(v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
function ativo_(r) { return norm_(r.ativo) !== 'nao'; }
function feito_(r) { return norm_(r.feito) === 'sim'; }
function soNumeros_(v) { return s_(v).replace(/\D/g, ''); }
function brl_(n) { return 'R$ ' + Number(n || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
function dataBR_(iso) { const p = iso.split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : iso; }
function seguro_(t) { t = s_(t); return /^[=+\-@]/.test(t) ? "'" + t : t; } // evita fórmulas injetadas
function esc_(t) { return s_(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }


/* ======================= ESTOQUE, RECEITAS E CLIENTES (painel) ======================= */
/** Planilha "Estoque de Insumos - Sweet Déa" (abas Estoque e Receitas). */
const ESTOQUE_SS_ID = '1thT5uF4G0maxxikVqx2ea5EplsA3MGfplxymEjK_bH4';
const GST_ESTOQUE = ['insumo', 'marca', 'categoria', 'embalagem', 'qtd', 'unidade', 'total', 'minimo', 'custo', 'fornecedor', 'validade', 'dias', 'status', 'obs'];
const GST_RECEITAS = ['produto', 'tamanho', 'rendimento', 'insumo', 'qtd', 'estoque', 'rende', 'obs'];
const GST_CLIENTES = ['whatsapp', 'nome', 'total', 'primeiro', 'ultimo', 'aniversario', 'observacoes'];

/** Lê as colunas de uma aba como texto (do jeito que aparece na planilha), guardando o número da linha. */
function gstLer_(sh, nomes, colChave) {
  if (!sh || sh.getLastRow() < 2) return [];
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, nomes.length).getDisplayValues();
  const out = [];
  v.forEach(function (l, i) {
    if (!String(l[colChave] || '').trim()) return;
    const o = { _l: i + 2 };
    nomes.forEach(function (n, j) { o[n] = l[j]; });
    out.push(o);
  });
  return out;
}

/** Tudo que as abas Estoque, Receitas e Clientes do painel precisam. */
function gst_dados() {
  exigirAdmin_();
  const est = SpreadsheetApp.openById(ESTOQUE_SS_ID);
  const clientes = gstLer_(ss_().getSheetByName('Clientes'), GST_CLIENTES, 0);
  clientes.forEach(function (c) { c.obs = c.observacoes; });
  return {
    estoque: gstLer_(est.getSheetByName('Estoque'), GST_ESTOQUE, 0),
    receitas: gstLer_(est.getSheetByName('Receitas'), GST_RECEITAS, 3),
    clientes: clientes
  };
}

/** Atualiza quantidade, estoque mínimo e validade de um insumo. */
function gst_salvarEstoque(l, campos) {
  exigirAdmin_();
  l = Number(l);
  const COL = { qtd: 5, minimo: 8, custo: 9, validade: 11 };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = SpreadsheetApp.openById(ESTOQUE_SS_ID).getSheetByName('Estoque');
    if (!(l >= 2 && l <= sh.getLastRow())) throw new Error('Linha inválida.');
    if (!s_(sh.getRange(l, 1).getValue())) throw new Error('Linha inválida.');
    Object.keys(campos || {}).forEach(function (k) {
      const c = COL[k];
      if (!c) return;
      let val = s_(campos[k]).trim();
      if (k === 'validade') {
        const m = val.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        val = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : '';
      } else {
        val = (k === 'custo' && val.indexOf(',') < 0) ? val.replace(/^R\$\s*/, '') : val.replace(/^R\$\s*/, '').replace(/\./g, '').replace(',', '.');
        const n = val === '' ? null : Number(val);
        if (n !== null && (isNaN(n) || n < 0)) throw new Error('Número inválido em ' + k + '.');
        val = n === null ? '' : n;
      }
      sh.getRange(l, c).setValue(val);
    });
  } finally {
    lock.releaseLock();
  }
  return true;
}


/* ======================= PAGAMENTO PAGBANK + WHATSAPP (via Make) ======================= */
/*
 * Propriedades do script usadas aqui:
 *   MAKE_TOKEN         senha combinada entre o Make e este script (o Make manda em todo pedido)
 *   MAKE_WEBHOOK_LINK  endereço do webhook do cenário "Gerar link PagBank" no Make
 * O passo a passo está no guia "Sweet Déa: integração Make, PagBank e WhatsApp" no Google Drive.
 */

/** Mapa nome-da-coluna -> número da coluna (1, 2, 3...) da aba Pedidos. */
function mkColunas_(sh) {
  const cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const m = {};
  cab.forEach(function (h, i) { m[norm_(h).replace(/\s+/g, '_')] = i + 1; });
  return m;
}

function mkUmaLinha_(v, max) {
  return s_(v).replace(/[\r\n\t]+/g, ' | ').replace(/ {2,}/g, ' ').trim().slice(0, max || 500);
}

function mkData_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'dd/MM/yyyy');
  const m = s_(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[3] + '/' + m[2] + '/' + m[1] : s_(v);
}

/** Recebe chamadas do Make. Corpo JSON: { token, acao: 'ping' | 'pagamento', ... } */
function doPost(e) {
  const saida = function (r) {
    return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
  };
  let d = {};
  try { d = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return saida({ ok: false, erro: 'JSON inválido' }); }
  const token = PropertiesService.getScriptProperties().getProperty('MAKE_TOKEN');
  if (!token || d.token !== token) return saida({ ok: false, erro: 'token inválido' });
  try {
    if (d.acao === 'ping') return saida({ ok: true, msg: marca_() + ' conectada' });
    if (d.acao === 'pagamento') return saida(mkPagamento_(d));
    return saida({ ok: false, erro: 'ação desconhecida' });
  } catch (err) {
    return saida({ ok: false, erro: String((err && err.message) || err) });
  }
}

/**
 * Marca o pedido como pago e devolve os textos (uma linha cada) para o modelo de WhatsApp.
 * Espera: pedido_id (o reference_id do PagBank), valor_centavos, metodo (PIX, CREDIT_CARD...).
 */
function mkPagamento_(d) {
  const id = s_(d.pedido_id).trim();
  if (!id) return { ok: false, erro: 'pedido_id vazio' };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = ss_().getSheetByName(ABAS.PEDIDOS);
    const c = mkColunas_(sh);
    const n = sh.getLastRow() - 1;
    if (n < 1) return { ok: false, erro: 'pedido não encontrado' };
    const ids = sh.getRange(2, c.id, n, 1).getValues().map(function (l) { return s_(l[0]).trim(); });
    const i = ids.indexOf(id);
    if (i < 0) return { ok: false, erro: 'pedido não encontrado' };
    const linha = i + 2;
    const v = sh.getRange(linha, 1, 1, sh.getLastColumn()).getValues()[0];
    const pega = function (k) { return c[k] ? v[c[k] - 1] : ''; };
    const valor = Number(d.valor_centavos) > 0 ? Number(d.valor_centavos) / 100 : num_(pega('total_estimado'));
    const jaPago = /^pago/i.test(s_(pega('pagamento')));
    if (!jaPago) {
      const metodo = { PIX: 'Pix', CREDIT_CARD: 'cartão de crédito', DEBIT_CARD: 'cartão de débito', BOLETO: 'boleto' }[s_(d.metodo).toUpperCase()] || s_(d.metodo);
      sh.getRange(linha, c.pagamento).setValue('Pago (PagBank' + (metodo ? ' • ' + metodo : '') + ') em ' + Utilities.formatDate(new Date(), tz_(), 'dd/MM HH:mm'));
      if (s_(pega('status')) === 'Novo') sh.getRange(linha, c.status).setValue('Confirmado');
      if (valor && !num_(pega('total_estimado')) && c.total_estimado) sh.getRange(linha, c.total_estimado).setValue(valor);
      CacheService.getScriptCache().remove(CACHE_KEY);
    }
    const entrega = mkData_(pega('data_entrega')) + (s_(pega('horario')) ? ' às ' + mkUmaLinha_(pega('horario'), 20) : '') + ' • ' + (s_(pega('tipo_entrega')) || 'a combinar') +
      (s_(pega('tipo_entrega')) === 'Entrega' && s_(pega('endereco')) ? ': ' + mkUmaLinha_(pega('endereco'), 150) : '');
    return {
      ok: true,
      ja_pago: jaPago,
      pedido: id,
      cliente: mkUmaLinha_(pega('nome'), 80) || 'Cliente',
      whatsapp_cliente: soNumeros_(pega('whatsapp')),
      entrega: entrega,
      itens: mkUmaLinha_(pega('itens'), 500) || 'ver no painel',
      valor: valor ? brl_(valor) : 'ver no painel',
      extrato: extratoPedido_(id)
    };
  } finally {
    lock.releaseLock();
  }
}

/** Painel: pede ao Make um link de pagamento do PagBank para o pedido da linha l. */
function pnl_linkPagamento(l, valor) {
  exigirAdmin_();
  const p = PropertiesService.getScriptProperties();
  const url = p.getProperty('MAKE_WEBHOOK_LINK');
  if (!url) throw new Error('A integração com o PagBank ainda não foi configurada no Make.');
  valor = Number(String(valor).replace(',', '.'));
  if (!(valor > 0)) throw new Error('Preencha o valor do pedido antes de gerar o link.');
  l = Number(l);
  const sh = ss_().getSheetByName(ABAS.PEDIDOS);
  if (!(l >= 2 && l <= sh.getLastRow())) throw new Error('Linha inválida.');
  const c = mkColunas_(sh);
  const v = sh.getRange(l, 1, 1, sh.getLastColumn()).getValues()[0];
  const pega = function (k) { return c[k] ? v[c[k] - 1] : ''; };
  const id = s_(pega('id')).trim();
  if (id.charAt(0) !== 'P') throw new Error('Linha inválida.');
  const corpo = {
    token: p.getProperty('MAKE_TOKEN'),
    pedido_id: id,
    valor: valor,
    valor_centavos: Math.round(valor * 100),
    cliente: mkUmaLinha_(pega('nome'), 80),
    whatsapp: soNumeros_(pega('whatsapp')),
    descricao: ('Encomenda ' + id + ' • ' + marca_()).slice(0, 60),
    itens: mkUmaLinha_(pega('itens'), 200)
  };
  const r = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify(corpo), muteHttpExceptions: true });
  const txt = r.getContentText();
  let link = '';
  try { const j = JSON.parse(txt); link = s_(j.link || j.url || ''); } catch (err) { link = (txt.match(/https:\/\/\S+/) || [''])[0]; }
  if (r.getResponseCode() >= 300 || !/^https:\/\//.test(link)) throw new Error('O Make não devolveu o link de pagamento (código ' + r.getResponseCode() + ').');
  if (c.total_estimado) sh.getRange(l, c.total_estimado).setValue(valor);
  if (c.pagamento) sh.getRange(l, c.pagamento).setValue('Aguardando pagamento (PagBank)');
  if (c.link_pagamento) sh.getRange(l, c.link_pagamento).setValue(link);
  CacheService.getScriptCache().remove(CACHE_KEY);
  return { link: link, valor: valor };
}


/**
 * Rode UMA vez pelo editor (escolha "configurarIntegracaoMake" e clique em Executar).
 * Cria a senha MAKE_TOKEN (se ainda não existir) e mostra no Registro de execução.
 * Essa senha vai no campo "token" dos módulos HTTP do Make.
 */
function configurarIntegracaoMake() {
  const p = PropertiesService.getScriptProperties();
  let t = p.getProperty('MAKE_TOKEN');
  if (!t) {
    t = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    p.setProperty('MAKE_TOKEN', t);
  }
  UrlFetchApp.getRequest('https://www.google.com'); // só para pedir a permissão de acessar o Make
  Logger.log('MAKE_TOKEN (copie para o Make): ' + t);
  Logger.log('MAKE_WEBHOOK_LINK atual: ' + (p.getProperty('MAKE_WEBHOOK_LINK') || '(ainda vazio: cole aqui o webhook do cenário "Gerar link PagBank")'));
}


/* ======================= LISTA DE COMPRAS, RESUMO DIÁRIO E BACKUP ======================= */

function cpNorm_(v) { return norm_(v).replace(/\s+/g, ' ').trim(); }
function cpIso_(d) { return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd'); }

/**
 * Calcula os insumos dos pedidos em aberto com entrega entre hoje e hoje + dias.
 * Regra das receitas (aba Receitas da planilha de Estoque):
 *  - a receita vale para um item do pedido quando o nome do item contém o "Produto" da receita
 *    (e, se a receita tiver "Tamanho / versão", quando o item também contém esse tamanho);
 *  - um item pode usar várias receitas (ex.: Bolo do seu jeito = massa + recheio + cobertura);
 *  - se o "Rendimento" for em unidades (ex.: "20 unidades", "12 cookies"), a receita é dividida pela quantidade pedida.
 */
function cpCalcular_(dias, soPedido) {
  dias = Math.max(0, Math.min(31, Number(dias) || 7));
  const est = SpreadsheetApp.openById(ESTOQUE_SS_ID);
  // estoque por insumo (soma de marcas diferentes com o mesmo nome)
  const shE = est.getSheetByName('Estoque');
  const tem = {}, nomes = {}, alertas = [], ml = {};
  if (shE.getLastRow() > 1) {
    const v = shE.getRange(2, 1, shE.getLastRow() - 1, 13).getValues();
    const d = shE.getRange(2, 1, shE.getLastRow() - 1, 13).getDisplayValues();
    v.forEach(function (l, i) {
      if (!s_(l[0]).trim()) return;
      const k = cpNorm_(l[0]);
      nomes[k] = nomes[k] || s_(l[0]).trim();
      if (/^(ml|l|litros?)$/i.test(s_(l[5]).trim())) ml[k] = true;
      tem[k] = (tem[k] || 0) + (Number(l[6]) || 0);
      const st = s_(d[i][12]);
      if (st === 'Repor' || st === 'Vencido' || st === 'Atenção') alertas.push({ insumo: s_(l[0]).trim(), marca: s_(l[1]), status: st, validade: d[i][10], total: d[i][6] });
    });
  }
  // receitas agrupadas
  const shR = est.getSheetByName('Receitas');
  const grupos = {};
  if (shR && shR.getLastRow() > 1) {
    shR.getRange(2, 1, shR.getLastRow() - 1, 5).getValues().forEach(function (l) {
      if (!s_(l[0]).trim() || !s_(l[3]).trim()) return;
      const g = s_(l[0]).trim() + '|' + s_(l[1]).trim();
      if (!grupos[g]) {
        const mu = s_(l[2]).match(/(\d+[.,]?\d*)\s*(un|unid|unidade|unidades|cookie|cookies|brownie|brownies|doce|doces|suspiro|suspiros|madeleine|madeleines)\b/i);
        grupos[g] = { produto: cpNorm_(l[0]), tamanho: cpNorm_(l[1]), rendeUn: mu ? Number(mu[1].replace(',', '.')) : 0, itens: [] };
      }
      grupos[g].itens.push({ k: cpNorm_(l[3]), nome: s_(l[3]).trim(), qtd: Number(l[4]) || 0 });
    });
  }
  const gl = Object.keys(grupos).map(function (k) { return grupos[k]; });
  const contem = function (txt, termo) {
    if (!termo) return true;
    const esc = termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('(^|[^a-z0-9])' + esc + '([^a-z0-9]|$)').test(txt);
  };
  // pedidos em aberto no período
  const hoje = new Date(), fim = new Date();
  fim.setDate(fim.getDate() + dias);
  const de = cpIso_(hoje), ate = cpIso_(fim);
  const peds = tabela_(ABAS.PEDIDOS).filter(function (p) {
    if (soPedido) return s_(p.id).trim() === s_(soPedido).trim();
    const d = s_(p.data_entrega);
    return d >= de && d <= ate && ['Entregue', 'Cancelado'].indexOf(s_(p.status)) < 0;
  });
  const precisa = {}, semReceita = {};
  peds.forEach(function (p) {
    s_(p.itens).split(/\n+/).forEach(function (linha) {
      const m = linha.trim().match(/^(\d+)\s*x\s+(.+)$/i);
      if (!m) return;
      const qtd = Number(m[1]);
      const desc = m[2].replace(/ — (R\$.*|sob consulta)\s*$/, '').trim();
      const txt = cpNorm_(desc);
      let achou = false;
      gl.forEach(function (g) {
        if (!contem(txt, g.produto) || !contem(txt, g.tamanho)) return;
        // se um produto de nome maior (ex.: "bolo de coco com abacaxi") também casa com a linha, ele vale no lugar do menor ("bolo de coco")
        if (gl.some(function (o) { return o.produto.length > g.produto.length && o.produto.indexOf(g.produto) >= 0 && contem(txt, o.produto) && contem(txt, o.tamanho); })) return;
        achou = true;
        const vezes = g.rendeUn ? qtd / g.rendeUn : qtd;
        g.itens.forEach(function (it) {
          precisa[it.k] = (precisa[it.k] || 0) + it.qtd * vezes;
          nomes[it.k] = nomes[it.k] || it.nome;
        });
      });
      if (!achou) semReceita[desc] = true;
    });
  });
  const insumos = Object.keys(precisa).map(function (k) {
    const t = tem[k] || 0, p = Math.round(precisa[k] * 10) / 10;
    return { insumo: nomes[k] || k, un: ml[k] ? 'ml' : 'g', precisa: p, tem: t, falta: Math.max(0, Math.round((p - t) * 10) / 10), noEstoque: k in tem };
  }).sort(function (a, b) { return (b.falta > 0) - (a.falta > 0) || a.insumo.localeCompare(b.insumo); });
  return { dias: dias, de: de, ate: ate, pedidos: peds.length, insumos: insumos, semReceita: Object.keys(semReceita), alertas: alertas, temReceitas: gl.length > 0 };
}

/** Painel: lista de compras. */
function gst_compras(dias) {
  exigirAdmin_();
  return cpCalcular_(dias);
}

/** Gatilhos de segunda a sábado às 8h, 12h e 18h: manda o resumo para os e-mails da Config (email_aviso). */
function enviarResumoDiario() {
  if (Utilities.formatDate(new Date(), tz_(), 'u') === '7') return; // domingo: não envia
  enviarResumoDiario_();
}

function enviarResumoDiario_(destino) {
  const cfg = config_();
  const para = destino || cfg.email_aviso;
  if (!para) return;
  const hoje = cpIso_(new Date());
  const am = new Date(); am.setDate(am.getDate() + 1);
  const amanha = cpIso_(am);
  const peds = tabela_(ABAS.PEDIDOS).filter(function (p) { return ['Entregue', 'Cancelado'].indexOf(s_(p.status)) < 0; });
  const lista = function (arr) {
    if (!arr.length) return '<p style="color:#888">Nenhum.</p>';
    return '<ul>' + arr.map(function (p) {
      return '<li><b>' + esc_(p.nome) + '</b> (' + esc_(p.id) + ', ' + esc_(p.status) + ')' + (p.horario ? ' às ' + esc_(p.horario) : '') + ' • ' + esc_(p.tipo_entrega || '') +
        '<br><span style="color:#674C32">' + esc_(s_(p.itens)).replace(/\n/g, '<br>') + '</span></li>';
    }).join('') + '</ul>';
  };
  const deHoje = peds.filter(function (p) { return s_(p.data_entrega) === hoje; });
  const deAmanha = peds.filter(function (p) { return s_(p.data_entrega) === amanha; });
  const novos = peds.filter(function (p) { return s_(p.status) === 'Novo'; });
  const hora = Number(Utilities.formatDate(new Date(), tz_(), 'H'));
  const saudacao = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
  const cp = cpCalcular_(2);
  const faltam = cp.insumos.filter(function (i) { return i.falta > 0; });
  const fmt = function (n) { return Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 1 }); };
  let html = '<div style="font-family:Arial,sans-serif;color:#674C32;max-width:620px">' +
    '<h2 style="color:#F25160;margin-bottom:4px">' + saudacao + ', equipe! 🍰</h2>' +
    '<p style="margin-top:0">Resumo de ' + Utilities.formatDate(new Date(), tz_(), "dd/MM/yyyy 'às' HH'h'mm") + '.</p>' +
    '<h3>Entregas de hoje (' + deHoje.length + ')</h3>' + lista(deHoje) +
    '<h3>Entregas de amanhã (' + deAmanha.length + ')</h3>' + lista(deAmanha) +
    '<h3>Pedidos novos esperando confirmação (' + novos.length + ')</h3>' + lista(novos);
  if (cp.temReceitas) {
    html += '<h3>Para comprar (pedidos de hoje e amanhã)</h3>' + (faltam.length ? '<ul>' + faltam.map(function (i) {
      return '<li><b>' + esc_(i.insumo) + '</b>: faltam ' + fmt(i.falta) + ' g (precisa ' + fmt(i.precisa) + ', tem ' + fmt(i.tem) + ')</li>';
    }).join('') + '</ul>' : '<p style="color:#3c7a3c">O estoque dá conta. ✔</p>');
  }
  if (cp.alertas.length) {
    html += '<h3>Estoque: atenção</h3><ul>' + cp.alertas.map(function (a) {
      return '<li><b>' + esc_(a.insumo) + '</b> (' + esc_(a.marca) + '): ' + esc_(a.status) + (a.validade ? ' • validade ' + esc_(a.validade) : '') + '</li>';
    }).join('') + '</ul>';
  }
  html += '<p style="margin-top:22px"><a href="' + painelUrl_() + '" style="background:#F25160;color:#fff;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:bold">Abrir o painel</a></p></div>';
  MailApp.sendEmail({ to: para, subject: marca_() + ' • Resumo das ' + Utilities.formatDate(new Date(), tz_(), "HH'h' 'de' dd/MM") + ' (' + deHoje.length + ' entrega' + (deHoje.length === 1 ? '' : 's') + ' hoje)', htmlBody: html, name: 'Sweet Déa App' });
}

/** Gatilho diário (22h): copia as duas planilhas para a pasta de backups e guarda os últimos 14 dias. */
function backupSemanal() {
  const it = DriveApp.getFoldersByName((marca_() + ' • Backups'));
  const pasta = it.hasNext() ? it.next() : DriveApp.createFolder((marca_() + ' • Backups'));
  const quando = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
  [ss_().getId(), ESTOQUE_SS_ID].forEach(function (id) {
    const f = DriveApp.getFileById(id);
    f.makeCopy(f.getName() + ' • backup ' + quando, pasta);
  });
  const arqs = [];
  const fs = pasta.getFiles();
  while (fs.hasNext()) arqs.push(fs.next());
  arqs.filter(function (f) { return / • backup \d{4}-\d{2}-\d{2}$/.test(f.getName()); })
    .sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); })
    .slice(28)
    .forEach(function (f) { f.setTrashed(true); });
}

/**
 * Rode UMA vez pelo editor (função "configurarRotinas" → Executar).
 * Cria os gatilhos: resumo de segunda a sábado às 8h, 12h e 18h, e backup todos os dias às 22h.
 * Também faz o primeiro backup e manda um resumo de teste só para quem executou.
 */
function configurarRotinas() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['enviarResumoDiario', 'backupSemanal'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  [8, 12, 18].forEach(function (h) {
    ScriptApp.newTrigger('enviarResumoDiario').timeBased().everyDays(1).atHour(h).nearMinute(0).inTimezone(tz_()).create();
  });
  ScriptApp.newTrigger('backupSemanal').timeBased().everyDays(1).atHour(22).nearMinute(0).inTimezone(tz_()).create();
  backupSemanal();
  enviarResumoDiario_(Session.getEffectiveUser().getEmail());
  Logger.log('Pronto: resumo de segunda a sábado às 8h, 12h e 18h para ' + (config_().email_aviso || '(email_aviso vazio na Config)') + ' e backup todos os dias às 22h na pasta "' + (marca_() + ' • Backups') + '".');
}


/* ======================= EXTRATO DE INSUMOS POR PEDIDO ======================= */
function fmtQtd_(n, un) {
  n = Math.round(Number(n) * 10) / 10;
  if (n >= 1000) return String(Math.round(n / 100) / 10).replace('.', ',') + (un === 'ml' ? ' L' : ' kg');
  return String(n).replace('.', ',') + ' ' + un;
}
/**
 * Extrato do consumo de insumos de UM pedido, a partir das fichas técnicas (aba Receitas da planilha de Estoque).
 * multilinha = false devolve tudo em uma linha só (exigência dos modelos de mensagem do WhatsApp).
 */
function extratoPedido_(id, multilinha) {
  try {
    const r = cpCalcular_(0, id);
    const sep = multilinha ? '\n' : ' • ';
    if (!r.pedidos) return 'Pedido ' + id + ' não encontrado.';
    if (!r.temReceitas) return 'Ainda não há fichas técnicas cadastradas na aba Receitas.';
    const partes = r.insumos.map(function (i) {
      return i.insumo + ': ' + fmtQtd_(i.precisa, i.un) + (i.falta > 0 ? ' (faltam ' + fmtQtd_(i.falta, i.un) + ')' : '');
    });
    let txt = partes.length ? partes.join(sep) : 'Nenhum item deste pedido tem ficha técnica.';
    if (r.semReceita.length) {
      txt += (multilinha ? '\n\n' : ' | ') + 'Sem ficha técnica: ' + r.semReceita.map(function (s) { return s.split(' | ')[0]; }).join(', ');
    }
    return multilinha ? txt : mkUmaLinha_(txt, 900);
  } catch (err) {
    return 'Não foi possível calcular o extrato: ' + String((err && err.message) || err);
  }
}
/** Painel: extrato do pedido, para a Déa conferir a qualquer momento. */
function pnl_extrato(id) {
  exigirAdmin_();
  return extratoPedido_(id, true);
}


/* ======================= FOTO DE REFERÊNCIA DO BOLO ======================= */
/** Site: recebe a imagem de referência (PNG/JPG em base64), salva no Drive e devolve o link. */
function enviarReferencia(dataUrl, nome) {
  const m = String(dataUrl || '').match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error('Envie uma imagem PNG ou JPG.');
  const bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > 5 * 1024 * 1024) throw new Error('A imagem é grande demais (máximo 5 MB).');
  const png = bytes[0] === -119 && bytes[1] === 80, jpg = bytes[0] === -1 && bytes[1] === -40;
  if (!png && !jpg) throw new Error('Envie uma imagem PNG ou JPG.');
  // trava simples contra abuso: no máximo 40 envios a cada 10 minutos
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get('ref_envios') || 0);
  if (n >= 40) throw new Error('Muitos envios agora. Tente de novo em alguns minutos.');
  cache.put('ref_envios', String(n + 1), 600);
  const arq = 'referencia-' + Utilities.formatDate(new Date(), tz_(), 'yyyyMMdd-HHmmss') + '-' + Utilities.getUuid().slice(0, 6) + (png ? '.png' : '.jpg');
  const f = DriveApp.getFolderById(pastaReferencias_()).createFile(Utilities.newBlob(bytes, png ? 'image/png' : 'image/jpeg', arq));
  f.setDescription('Enviada pelo site. Nome original: ' + s_(nome).slice(0, 120));
  return { url: 'https://drive.google.com/file/d/' + f.getId() + '/view' };
}


/** Tamanhos ou opções de um produto do cardápio. Coluna "opcoes", ex.: "Forma M: 53,70 | Forma G: 107". */
function opcoesProd_(txt) {
  return s_(txt).split(/\s*[|;\n]\s*/).map(function (p) {
    const m = p.match(/^(.+?)\s*[:=]\s*(?:R\$\s*)?(\d[\d.]*(?:,\d+)?)\s*$/);
    if (!m) return null;
    const v = Number(m[2].indexOf(',') >= 0 ? m[2].replace(/\./g, '').replace(',', '.') : m[2]);
    return isNaN(v) ? null : { nome: m[1].trim(), preco: v };
  }).filter(Boolean);
}


/** Foto de cada opção. Coluna "fotos_opcoes", ex.: "Blondie: https://drive.google.com/file/d/ID/view | Branco: ...". */
function fotosOpcoes_(txt) {
  const o = {};
  s_(txt).split(/\s*[|\n]\s*/).forEach(function (p) {
    const m = p.match(/^(.+?)\s*:\s*(https?:\/\/\S+)$/);
    if (m) o[m[1].trim()] = img_(m[2]);
  });
  return o;
}

/* ======================= PRECIFICAÇÃO (painel) ======================= */
/** Linhas da aba "Ajustes de preço" que o painel pode editar (coluna B). */
const PREC_AJ = { hora: 4, tarifa: 5, forno: 6, faturamento: 9, taxa: 11, margem: 12 };
/** Custos e preços sugeridos da aba "Precificação", com o preço que está hoje no site. */
function pnl_precos() {
  exigirAdmin_();
  const est = SpreadsheetApp.openById(ESTOQUE_SS_ID);
  const aj = est.getSheetByName('Ajustes de preço'), sh = est.getSheetByName('Precificação');
  if (!aj || !sh) throw new Error('As abas de precificação não foram encontradas na planilha de estoque.');
  const a = aj.getRange(1, 2, 12, 1).getValues().map(function (r) { return r[0]; });
  const ajustes = { hora: a[3], tarifa: a[4], forno: a[5], fornoHora: a[6], fixos: a[7], faturamento: a[8], pctFixos: a[9], taxa: a[10], margem: a[11] };
  const n = Math.max(sh.getLastRow() - 1, 0);
  const v = n ? sh.getRange(2, 1, n, 13).getValues() : [];
  const card = tabela_(ABAS.CARDAPIO).filter(ativo_);
  const precoSite = function (prod, tam) {
    const p = card.filter(function (c) { return norm_(c.nome) === norm_(prod); })[0];
    if (!p) return null;
    const ops = opcoesProd_(p.opcoes);
    if (ops.length) {
      const o = ops.filter(function (x) { return norm_(x.nome) === norm_(tam); })[0];
      return o ? o.preco : null;
    }
    return s_(tam) ? null : num_(p.preco);
  };
  const numOu = function (x) { return typeof x === 'number' ? x : null; };
  const itens = [];
  v.forEach(function (l, i) {
    if (!s_(l[0]).trim()) return;
    const manual = numOu(l[10]);
    itens.push({
      _l: i + 2, produto: s_(l[0]), tamanho: s_(l[1]), rende: Number(l[2]) || 1,
      custoReceita: Number(l[3]) || 0, semPreco: Number(l[4]) || 0,
      embalagem: numOu(l[5]), trabalho: numOu(l[6]), forno: numOu(l[7]),
      custoUn: numOu(l[8]), sugerido: numOu(l[9]),
      atual: manual != null ? manual : precoSite(l[0], l[1])
    });
  });
  return { ajustes: ajustes, itens: itens };
}
/** Salva embalagem, tempo de trabalho e tempo de forno de um produto na aba "Precificação". */
function pnl_salvarPreco(l, campos) {
  exigirAdmin_();
  l = Number(l);
  const COL = { embalagem: 6, trabalho: 7, forno: 8 };
  const sh = SpreadsheetApp.openById(ESTOQUE_SS_ID).getSheetByName('Precificação');
  if (!(l >= 2 && l <= sh.getLastRow()) || !s_(sh.getRange(l, 1).getValue())) throw new Error('Linha inválida.');
  Object.keys(campos || {}).forEach(function (k) {
    if (COL[k]) sh.getRange(l, COL[k]).setValue(numPt_(campos[k], k));
  });
  return true;
}
/** Salva os ajustes gerais (hora, energia, faturamento, taxa e margem). */
function pnl_salvarAjustes(campos) {
  exigirAdmin_();
  const sh = SpreadsheetApp.openById(ESTOQUE_SS_ID).getSheetByName('Ajustes de preço');
  Object.keys(campos || {}).forEach(function (k) {
    const r = PREC_AJ[k];
    if (!r) return;
    let v = numPt_(campos[k], k);
    if ((k === 'taxa' || k === 'margem') && v !== '') {
      if (v >= 1) v = v / 100;
      if (v >= 0.9) throw new Error('Porcentagem alta demais em ' + k + '.');
    }
    sh.getRange(r, 2).setValue(v);
  });
  return true;
}

function pnl_cursoFeito(l, feito) {
  exigirAdmin_();
  return pnl_salvar('cursos', l, { feito: feito ? 'SIM' : '' });
}
/** Converte "12,90", "R$ 1.234,50" ou "3%" em número; vazio vira ''. */
function numPt_(t, nome) {
  let s = s_(t).trim().replace(/^R\$\s*/, '').replace('%', '').trim();
  if (s === '') return '';
  if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  if (isNaN(n) || n < 0) throw new Error('Número inválido em ' + nome + '.');
  return n;
}
