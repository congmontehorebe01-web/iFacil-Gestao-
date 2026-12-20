/* ============================================================================
   iFácil Gestão — app.js (site estático, sem build)
   Dados reais no Supabase (projeto ifacil-gestao). O app começa VAZIO:
   nenhum cliente, venda ou valor de demonstração. Tudo que aparece aqui
   foi digitado pelo proprietário.
   Tabelas usadas (iguais ao schema.sql): clientes, fornecedores, produtos,
   estoque_movimentacoes, ordens_servico, os_pecas, vendas, venda_itens,
   compras, compra_itens, financeiro, reservas, reserva_movimentacoes,
   fidelidade, fidelidade_movimentacoes, taxas_cartao, registro_alteracoes
   ========================================================================== */

let sb = null;
let DB = {};           // cache de todas as tabelas
let MODULO = "dashboard";
let PERIODO = "mes";   // hoje | 7dias | mes | anterior | personalizado
let PERIODO_INI = "", PERIODO_FIM = "";
let MES_DRE = "";      // AAAA-MM
let MES_DRE_CMP = "";
let vendaItens = [];   // itens temporários do form de venda
let compraItens = [];  // itens temporários do form de compra
let osPecasTemp = [];  // peças temporárias do form de OS
let clienteAberto = null;

// ------------------------- utilidades -------------------------
const $ = (id) => document.getElementById(id);
const BRL = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const num = (v) => { const n = parseFloat(String(v).replace(",", ".")); return isNaN(n) ? 0 : n; };
const arred = (v) => Math.round((Number(v) || 0) * 100) / 100;
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function fmtData(iso) {
  if (!iso) return "—";
  const p = String(iso).slice(0, 10).split("-");
  return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : iso;
}
function hojeISO() { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
function somaDias(iso, dias) { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + dias); return d.toISOString().slice(0, 10); }
function msg(html, tipo) { const el = $("msg"); if (!el) return; el.innerHTML = html ? '<div class="' + (tipo || "ok") + '">' + html + "</div>" : ""; if (html) setTimeout(() => { el.innerHTML = ""; }, 6000); }
function baixarArquivo(nome, conteudo, tipoMime) {
  const blob = new Blob([conteudo], { type: tipoMime || "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = nome; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function paraCSV(linhas) {
  return linhas.map((l) => l.map((c) => '"' + String(c ?? "").replace(/"/g, '""') + '"').join(";")).join("\n");
}
function nomeCliente(id) { const c = (DB.clientes || []).find((x) => x.id === id); return c ? c.nome : "—"; }
function nomeProduto(id) { const p = (DB.produtos || []).find((x) => x.id === id); return p ? p.nome : "—"; }
function nomeFornecedor(id) { const f = (DB.fornecedores || []).find((x) => x.id === id); return f ? (f.empresa || f.nome) : "—"; }

// ------------------------- Supabase / auth -------------------------
function configOk() {
  const c = window.IFACIL_CONFIG || {};
  return c.SUPABASE_URL && c.SUPABASE_ANON_KEY &&
    !String(c.SUPABASE_URL).includes("COLE_AQUI") &&
    !String(c.SUPABASE_ANON_KEY).includes("COLE_AQUI");
}
function initSupabase() {
  if (!configOk()) { $("config-aviso").style.display = "block"; return false; }
  sb = window.supabase.createClient(window.IFACIL_CONFIG.SUPABASE_URL, window.IFACIL_CONFIG.SUPABASE_ANON_KEY);
  return true;
}
async function entrar(email, senha) {
  const { error } = await sb.auth.signInWithPassword({ email, password: senha });
  if (error) throw error;
}
async function sair() {
  await sb.auth.signOut();
  location.reload();
}
function mostrarApp(email) {
  $("tela-login").style.display = "none";
  $("app").classList.add("ativo");
  $("usuario-logado").textContent = email || "";
}

// ------------------------- carregamento -------------------------
const TABELAS = ["clientes", "fornecedores", "produtos", "estoque_movimentacoes", "ordens_servico", "os_pecas", "vendas", "venda_itens", "compras", "compra_itens", "financeiro", "reservas", "reserva_movimentacoes", "fidelidade", "fidelidade_movimentacoes", "taxas_cartao", "registro_alteracoes"];
// Tabelas sem a coluna created_at: ordenar por ela dá erro e a tabela
// inteira vinha vazia (foi assim que a reserva ficou zerada).
const SEM_CREATED_AT = ["os_pecas", "venda_itens", "compra_itens", "reservas", "fidelidade"];
async function carregarTudo() {
  DB = {};
  for (const t of TABELAS) {
    let q = sb.from(t).select("*");
    if (!SEM_CREATED_AT.includes(t)) q = q.order("created_at", { ascending: false });
    const { data, error } = await q;
    if (error) { console.error("Erro ao ler " + t, error); DB[t] = []; }
    else DB[t] = data || [];
  }
  await sincronizarSaldosReservas();
}
// O saldo da reserva é a soma das movimentações. Se o saldo gravado divergir
// (ex.: depósitos feitos enquanto a tabela não carregava), corrige sozinho.
async function sincronizarSaldosReservas() {
  const movs = DB.reserva_movimentacoes || [];
  const res = DB.reservas || [];
  if (!res.length) return;
  for (const r of res) {
    const calc = arred(movs.filter((m) => m.reserva_tipo === r.tipo).reduce((s, m) => s + (m.tipo === "deposito" ? Number(m.valor) : -Number(m.valor)), 0));
    if (Math.abs(calc - Number(r.saldo)) > 0.009) {
      await sb.from("reservas").update({ saldo: calc, updated_at: new Date().toISOString() }).eq("tipo", r.tipo);
      r.saldo = calc;
    }
  }
}
async function logAcao(tabela, registroId, acao, detalhe) {
  try { await sb.from("registro_alteracoes").insert({ tabela, registro_id: registroId, acao, detalhe: detalhe || "" }); } catch (e) { /* log não pode travar a operação */ }
}

// ------------------------- regras de negócio -------------------------
// Reserva automática de 15% sobre o valor BRUTO efetivamente recebido.
// Nunca sobre empréstimos, aportes pessoais ou transferências internas.
async function reservar15(valorBruto, origemTipo, origemId, descricao) {
  const valor = arred((Number(valorBruto) || 0) * 0.15);
  if (valor <= 0) return 0;
  const { error } = await sb.from("reserva_movimentacoes").insert({
    reserva_tipo: "capital", tipo: "deposito", valor,
    origem_tipo: origemTipo, origem_id: origemId, descricao: descricao || ("Reserva 15% — " + origemTipo)
  });
  if (error) { console.error("reserva 15%", error); msg("Erro na reserva 15%: " + error.message, "erro"); return 0; }
  const { data: linha } = await sb.from("reservas").select("saldo").eq("tipo", "capital").maybeSingle();
  const novoSaldo = arred((Number(linha ? linha.saldo : 0) + valor));
  await sb.from("reservas").update({ saldo: novoSaldo, updated_at: new Date().toISOString() }).eq("tipo", "capital");
  return valor;
}
// Estorno proporcional da reserva (reembolso).
async function estornarReserva(valorBruto, origemTipo, origemId, descricao) {
  const valor = arred((Number(valorBruto) || 0) * 0.15);
  if (valor <= 0) return 0;
  await sb.from("reserva_movimentacoes").insert({
    reserva_tipo: "capital", tipo: "estorno", valor,
    origem_tipo: origemTipo, origem_id: origemId, descricao: descricao || ("Estorno 15% — " + origemTipo)
  });
  const { data: linha } = await sb.from("reservas").select("saldo").eq("tipo", "capital").maybeSingle();
  const novoSaldo = arred(Math.max(0, (Number(linha ? linha.saldo : 0) - valor)));
  await sb.from("reservas").update({ saldo: novoSaldo, updated_at: new Date().toISOString() }).eq("tipo", "capital");
  return valor;
}
async function ajustarEstoque(produtoId, delta, tipoMov, origemTipo, origemId, observacao) {
  const p = (DB.produtos || []).find((x) => x.id === produtoId);
  if (!p) return;
  const novaQtd = (Number(p.quantidade) || 0) + delta;
  await sb.from("produtos").update({ quantidade: novaQtd }).eq("id", produtoId);
  await sb.from("estoque_movimentacoes").insert({
    produto_id: produtoId, tipo: tipoMov, quantidade: Math.abs(delta),
    origem_tipo: origemTipo || null, origem_id: origemId || null, observacao: observacao || ""
  });
}
async function lancarFinanceiro(lanc) {
  const { data, error } = await sb.from("financeiro").insert(lanc).select().single();
  if (error) throw error;
  return data;
}
// 1 carimbo por OS concluída ou venda paga, sem duplicar a mesma origem.
async function darCarimbo(clienteId, origemTipo, origemId) {
  if (!clienteId) return;
  const ja = (DB.fidelidade_movimentacoes || []).some((m) => m.tipo === "carimbo" && m.origem_tipo === origemTipo && m.origem_id === origemId);
  if (ja) return;
  await sb.from("fidelidade_movimentacoes").insert({ cliente_id: clienteId, tipo: "carimbo", origem_tipo: origemTipo, origem_id: origemId });
  let fid = (DB.fidelidade || []).find((f) => f.cliente_id === clienteId);
  let carimbos = (fid ? Number(fid.carimbos) : 0) + 1;
  let premios = fid ? Number(fid.premios_disponiveis) : 0;
  while (carimbos >= 5) { carimbos -= 5; premios += 1; } // 5 carimbos = 1 prêmio
  if (fid) await sb.from("fidelidade").update({ carimbos, premios_disponiveis: premios, updated_at: new Date().toISOString() }).eq("cliente_id", clienteId);
  else await sb.from("fidelidade").insert({ cliente_id: clienteId, carimbos, premios_disponiveis: premios });
}

// ------------------------- navegação -------------------------
const TITULOS = {
  dashboard: "Dashboard", clientes: "Clientes", os: "Ordens de Serviço", produtos: "Produtos e Estoque",
  vendas: "Vendas", compras: "Compras", fornecedores: "Fornecedores", financeiro: "Financeiro",
  reservas: "Reservas Financeiras", fidelidade: "Fidelidade", dre: "DRE Gerencial",
  relatorios: "Relatórios", configuracoes: "Configurações"
};
function irPara(mod) {
  MODULO = mod;
  document.querySelectorAll(".nav-btn[data-modulo]").forEach((b) => b.classList.toggle("ativo", b.dataset.modulo === mod));
  document.querySelectorAll(".modulo").forEach((s) => s.classList.remove("ativo"));
  $("mod-" + mod).classList.add("ativo");
  $("titulo-modulo").textContent = TITULOS[mod] || mod;
  $("sidebar").classList.remove("aberta");
  render(mod);
  window.scrollTo(0, 0);
}
function render(mod) {
  const fns = {
    dashboard: renderDashboard, clientes: renderClientes, os: renderOS, produtos: renderProdutos,
    vendas: renderVendas, compras: renderCompras, fornecedores: renderFornecedores,
    financeiro: renderFinanceiro, reservas: renderReservas, fidelidade: renderFidelidade,
    dre: renderDRE, relatorios: renderRelatorios, configuracoes: renderConfiguracoes
  };
  if (fns[mod]) fns[mod]();
}
async function recarregar(mod) { await carregarTudo(); render(mod || MODULO); }

// ------------------------- período (dashboard) -------------------------
function periodoRange() {
  const h = hojeISO();
  if (PERIODO === "hoje") return [h, h];
  if (PERIODO === "7dias") return [somaDias(h, -6), h];
  if (PERIODO === "mes") return [h.slice(0, 8) + "01", h];
  if (PERIODO === "anterior") {
    const d = new Date(); d.setMonth(d.getMonth() - 1);
    const ini = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-01";
    const fim = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    return [ini, fim.getFullYear() + "-" + String(fim.getMonth() + 1).padStart(2, "0") + "-" + String(fim.getDate()).padStart(2, "0")];
  }
  return [PERIODO_INI || h, PERIODO_FIM || h];
}
function noPeriodo(dataISO, ini, fim) {
  if (!dataISO) return false;
  const d = String(dataISO).slice(0, 10);
  return d >= ini && d <= fim;
}
function botoesPeriodo() {
  const ops = [["hoje", "Hoje"], ["7dias", "Últimos 7 dias"], ["mes", "Este mês"], ["anterior", "Mês anterior"], ["personalizado", "Personalizado"]];
  let h = '<div class="filtros">' + ops.map(([v, l]) => '<button class="btn secundario pequeno' + (PERIODO === v ? " ativo" : "") + '" onclick="setPeriodo(\'' + v + '\')">' + l + "</button>").join("");
  if (PERIODO === "personalizado") {
    h += ' <input type="date" id="f-ini" value="' + PERIODO_INI + '"> até <input type="date" id="f-fim" value="' + PERIODO_FIM + '"> <button class="btn pequeno" onclick="aplicarPeriodoPersonalizado()">Aplicar</button>';
  }
  return h + "</div>";
}
function setPeriodo(p) { PERIODO = p; renderDashboard(); }
function aplicarPeriodoPersonalizado() {
  PERIODO_INI = $("f-ini").value; PERIODO_FIM = $("f-fim").value;
  if (!PERIODO_INI || !PERIODO_FIM) { msg("Escolhe a data inicial e a final.", "erro"); return; }
  renderDashboard();
}
function vazio(titulo, texto) {
  return '<div class="vazio"><strong>' + titulo + "</strong><br>" + texto + "</div>";
}

// ------------------------- DASHBOARD -------------------------
function renderDashboard() {
  const el = $("mod-dashboard");
  const [ini, fim] = periodoRange();
  const fin = DB.financeiro || [];
  const rec = fin.filter((f) => f.tipo === "receita" && !f.pessoal && noPeriodo(f.data, ini, fim));
  const des = fin.filter((f) => f.tipo === "despesa" && !f.pessoal && noPeriodo(f.data, ini, fim));
  const recPago = rec.reduce((s, f) => s + (Number(f.valor_pago) || 0), 0);
  const desPago = des.reduce((s, f) => s + (Number(f.valor_pago) || 0), 0);
  const cmv = (DB.vendas || []).filter((v) => noPeriodo(v.data_venda, ini, fim)).reduce((s, v) => s + (Number(v.custo_total) || 0), 0)
    + (DB.ordens_servico || []).filter((o) => o.pago && noPeriodo(o.data_conclusao || o.data_entrada, ini, fim)).reduce((s, o) => s + (Number(o.valor_pecas) || 0), 0);
  const lucro = arred(recPago - desPago - cmv);
  const osAbertas = (DB.ordens_servico || []).filter((o) => !["concluido", "aguardando_retirada", "entregue", "cancelado"].includes(o.status)).length;
  const osConcluidas = (DB.ordens_servico || []).filter((o) => ["concluido", "entregue"].includes(o.status) && noPeriodo(o.data_conclusao || o.data_entrada, ini, fim)).length;
  const estoqueTotal = (DB.produtos || []).reduce((s, p) => s + (Number(p.quantidade) || 0), 0);
  const aReceber = fin.filter((f) => f.tipo === "receita" && f.status !== "pago").reduce((s, f) => s + ((Number(f.valor) || 0) - (Number(f.valor_pago) || 0)), 0);
  const aPagar = fin.filter((f) => f.tipo === "despesa" && f.status !== "pago").reduce((s, f) => s + ((Number(f.valor) || 0) - (Number(f.valor_pago) || 0)), 0);
  // O saldo exibido é a soma das movimentações (a fonte da verdade) — o
  // saldo gravado na tabela já ficou zerado/errado antes e não é confiável.
  const movsReserva = (DB.reserva_movimentacoes || []).filter((m) => m.reserva_tipo === "capital");
  const reservaCapital = movsReserva.length
    ? arred(movsReserva.reduce((s, m) => s + (m.tipo === "deposito" ? Number(m.valor) : -Number(m.valor)), 0))
    : (((DB.reservas || []).find((r) => r.tipo === "capital") || {}).saldo || 0);

  // últimos 6 meses: receita x despesa
  const meses = [];
  const agora = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(agora.getFullYear(), agora.getMonth() - i, 1);
    meses.push({ rotulo: d.toLocaleDateString("pt-BR", { month: "short" }), ini: d.toISOString().slice(0, 8) + "01", fim: new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10) });
  }
  const dadosMeses = meses.map((m) => ({
    rotulo: m.rotulo,
    rec: fin.filter((f) => f.tipo === "receita" && !f.pessoal && noPeriodo(f.data, m.ini, m.fim)).reduce((s, f) => s + (Number(f.valor_pago) || 0), 0),
    des: fin.filter((f) => f.tipo === "despesa" && !f.pessoal && noPeriodo(f.data, m.ini, m.fim)).reduce((s, f) => s + (Number(f.valor_pago) || 0), 0)
  }));
  const maxV = Math.max(1, ...dadosMeses.map((m) => Math.max(m.rec, m.des)));

  const topServicos = {};
  (DB.ordens_servico || []).forEach((o) => { if (o.servico) topServicos[o.servico] = (topServicos[o.servico] || 0) + 1; });
  const topServicosHtml = Object.entries(topServicos).sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([s, q]) => "<div class='dre-linha'><span>" + esc(s) + "</span><strong>" + q + "</strong></div>").join("") || vazio("Nenhum serviço registrado ainda", "As ordens de serviço concluídas vão aparecer aqui.");
  const topProdutos = {};
  (DB.venda_itens || []).forEach((i) => { topProdutos[i.produto_id] = (topProdutos[i.produto_id] || 0) + (Number(i.quantidade) || 0); });
  const topProdutosHtml = Object.entries(topProdutos).sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([id, q]) => "<div class='dre-linha'><span>" + esc(nomeProduto(id)) + "</span><strong>" + q + " un.</strong></div>").join("") || vazio("Nenhuma venda registrada ainda", "As vendas vão aparecer aqui.");

  const premios = (DB.fidelidade || []).filter((f) => Number(f.premios_disponiveis) > 0);
  const quaseLa = (DB.fidelidade || []).filter((f) => Number(f.carimbos) === 4 && Number(f.premios_disponiveis) === 0);

  el.innerHTML = botoesPeriodo() +
    '<div class="cards">' +
    '<div class="card verde"><small>Faturamento (' + fmtData(ini) + " a " + fmtData(fim) + ")</small><strong>" + BRL(recPago) + "</strong><div class='detalhe'>Recebido no período</div></div>" +
    '<div class="card vermelho"><small>Despesas do período</small><strong>' + BRL(desPago) + "</strong><div class='detalhe'>Pagas no período</div></div>" +
    '<div class="card ' + (lucro >= 0 ? "verde" : "vermelho") + '"><small>Lucro líquido gerencial</small><strong>' + BRL(lucro) + "</strong><div class='detalhe'>Receitas − despesas − custos</div></div>" +
    '<div class="card azul"><small>Reserva de capital (15%)</small><strong>' + BRL(reservaCapital) + "</strong><div class='detalhe'>Separada automaticamente</div></div>" +
    '<div class="card"><small>OS abertas</small><strong>' + osAbertas + "</strong></div>" +
    '<div class="card"><small>Serviços concluídos</small><strong>' + osConcluidas + "</strong><div class='detalhe'>No período</div></div>" +
    '<div class="card"><small>Produtos em estoque</small><strong>' + estoqueTotal + " un.</strong></div>" +
    '<div class="card"><small>Contas a receber</small><strong>' + BRL(aReceber) + "</strong></div>" +
    '<div class="card"><small>Contas a pagar</small><strong>' + BRL(aPagar) + "</strong></div>" +
    "</div>" +
    '<div class="painel"><h3>Faturamento x despesas — últimos 6 meses</h3>' +
    (dadosMeses.every((m) => m.rec === 0 && m.des === 0) ? vazio("Sem movimentação nos últimos 6 meses", "Quando houver receitas e despesas, o gráfico aparece aqui.") :
      '<div class="barra-grafico">' + dadosMeses.map((m) =>
        '<div class="coluna"><span class="valor">' + BRL(m.rec) + '</span><div class="barra" style="height:' + Math.max(3, (m.rec / maxV) * 100) + 'px"></div><div class="barra despesa" style="height:' + Math.max(3, (m.des / maxV) * 100) + 'px"></div><span class="rotulo">' + m.rotulo + "</span></div>").join("") + "</div>" +
      '<p style="font-size:13px;color:var(--muted);margin-top:8px"><span style="color:var(--azul-claro)">■</span> Receita &nbsp; <span style="color:var(--vermelho)">■</span> Despesa</p>') +
    "</div>" +
    '<div class="painel"><h3>⭐ Fidelidade — atenção</h3>' +
    (premios.length === 0 && quaseLa.length === 0 ? vazio("Nenhum cliente com prêmio ou perto de completar", "Os carimbos aparecem quando uma OS é concluída ou uma venda é paga.") :
      (premios.map((f) => "<div class='dre-linha'><span>🎁 " + esc(nomeCliente(f.cliente_id)) + " — prêmio disponível</span><button class='btn pequeno' onclick=\"irPara('fidelidade')\">Ver cartão</button></div>").join("") +
       quaseLa.map((f) => "<div class='dre-linha'><span>⏳ " + esc(nomeCliente(f.cliente_id)) + " — falta 1 carimbo</span><button class='btn pequeno secundario' onclick=\"irPara('fidelidade')\">Ver cartão</button></div>").join(""))) +
    "</div>" +
    '<div class="painel"><h3>Serviços mais realizados</h3>' + topServicosHtml + "</div>" +
    '<div class="painel"><h3>Produtos mais vendidos</h3>' + topProdutosHtml + "</div>";
}

// ------------------------- CLIENTES -------------------------
function renderClientes() {
  const el = $("mod-clientes");
  const lista = DB.clientes || [];
  let h = '<details><summary>＋ Novo cliente</summary><form id="form-cliente" class="painel"><div class="form-grid">' +
    '<div><label>Nome completo *</label><input name="nome" required></div>' +
    '<div><label>CPF (opcional)</label><input name="cpf"></div>' +
    '<div><label>Telefone</label><input name="telefone" type="tel"></div>' +
    '<div><label>WhatsApp</label><input name="whatsapp" type="tel"></div>' +
    '<div class="largo"><label>Endereço</label><input name="endereco"></div>' +
    '<div class="largo"><label>Observações</label><textarea name="observacoes"></textarea></div>' +
    '</div><div class="form-acoes"><button class="btn" type="submit">Salvar cliente</button></div></form></details>';
  if (lista.length === 0) {
    el.innerHTML = h + vazio("Nenhum cliente cadastrado ainda", "Cadastra o primeiro cliente acima. O sistema começa vazio — nenhum dado de demonstração.");
  } else {
  h += '<div class="tabela-wrap"><table><tr><th>Nome</th><th>Telefone / WhatsApp</th><th>OS</th><th>Compras</th><th>Pendências</th><th></th></tr>' +
    lista.map((c) => {
      const nOS = (DB.ordens_servico || []).filter((o) => o.cliente_id === c.id).length;
      const nV = (DB.vendas || []).filter((v) => v.cliente_id === c.id).length;
      const pend = (DB.financeiro || []).filter((f) => f.origem_tipo === "venda" && f.status !== "pago" && (DB.vendas || []).some((v) => v.id === f.origem_id && v.cliente_id === c.id)).length;
      return "<tr><td class='wrap'><strong>" + esc(c.nome) + "</strong></td><td>" + esc(c.telefone || "") + "<br>" + esc(c.whatsapp || "") + "</td><td>" + nOS + "</td><td>" + nV + "</td><td>" + (pend > 0 ? '<span class="tag amarelo">' + pend + " pendente(s)</span>" : "—") + "</td>" +
        "<td><button class='btn pequeno secundario' onclick=\"verCliente('" + c.id + "')\">Histórico</button> " +
        "<button class='btn pequeno perigo' onclick=\"excluirRegistro('clientes','" + c.id + "','clientes')\">Excluir</button></td></tr>";
    }).join("") + "</table></div><div id='detalhe-cliente'></div>";
  el.innerHTML = h;
  }
  $("form-cliente").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const { data, error } = await sb.from("clientes").insert({
      nome: f.get("nome").trim(), cpf: f.get("cpf").trim() || null, telefone: f.get("telefone").trim(),
      whatsapp: f.get("whatsapp").trim(), endereco: f.get("endereco").trim(), observacoes: f.get("observacoes").trim()
    }).select().single();
    if (error) { msg("Erro ao salvar: " + error.message, "erro"); return; }
    await logAcao("clientes", data.id, "criar", data.nome);
    msg("Cliente salvo."); await recarregar("clientes");
  });
}
function verCliente(id) {
  const c = (DB.clientes || []).find((x) => x.id === id);
  if (!c) return;
  clienteAberto = id;
  const osList = (DB.ordens_servico || []).filter((o) => o.cliente_id === id);
  const vendas = (DB.vendas || []).filter((v) => v.cliente_id === id);
  const fid = (DB.fidelidade || []).find((f) => f.cliente_id === id);
  const el = $("detalhe-cliente");
  el.innerHTML = '<div class="painel"><h3>' + esc(c.nome) + '</h3>' +
    '<p style="color:var(--muted);font-size:14px">' + esc(c.telefone || "") + (c.whatsapp ? " · WhatsApp: " + esc(c.whatsapp) : "") + (c.endereco ? "<br>" + esc(c.endereco) : "") + (c.observacoes ? "<br>" + esc(c.observacoes) : "") + "<br>Cadastrado em " + fmtData(c.created_at) + "</p>" +
    '<p>⭐ Fidelidade: ' + (fid ? Number(fid.carimbos) + "/5 carimbos · " + Number(fid.premios_disponiveis) + " prêmio(s) disponível(is)" : "0/5 carimbos") + "</p>" +
    "<h4>Ordens de serviço</h4>" +
    (osList.length ? '<div class="tabela-wrap"><table><tr><th>Nº</th><th>Aparelho</th><th>Serviço</th><th>Status</th><th>Valor</th></tr>' +
      osList.map((o) => "<tr><td>#" + o.numero + "</td><td>" + esc(o.marca || "") + " " + esc(o.modelo || "") + "</td><td>" + esc(o.servico || "") + "</td><td>" + esc(o.status) + "</td><td>" + BRL(o.valor_total) + "</td></tr>").join("") + "</table></div>" : vazio("Sem ordens de serviço", "")) +
    "<h4>Compras</h4>" +
    (vendas.length ? '<div class="tabela-wrap"><table><tr><th>Nº</th><th>Data</th><th>Pagamento</th><th>Valor</th></tr>' +
      vendas.map((v) => "<tr><td>#" + v.numero + "</td><td>" + fmtData(v.data_venda) + "</td><td>" + esc(v.forma_pagamento || "") + "</td><td>" + BRL(v.valor_total) + "</td></tr>").join("") + "</table></div>" : vazio("Sem compras registradas", "")) +
    "</div>";
  el.scrollIntoView({ behavior: "smooth" });
}

// ------------------------- FORNECEDORES -------------------------
function renderFornecedores() {
  const el = $("mod-fornecedores");
  const lista = DB.fornecedores || [];
  let h = '<details><summary>＋ Novo fornecedor</summary><form id="form-fornecedor" class="painel"><div class="form-grid">' +
    '<div><label>Nome *</label><input name="nome" required></div>' +
    '<div><label>Empresa</label><input name="empresa"></div>' +
    '<div><label>Telefone</label><input name="telefone" type="tel"></div>' +
    '<div><label>WhatsApp</label><input name="whatsapp" type="tel"></div>' +
    '<div class="largo"><label>Endereço</label><input name="endereco"></div>' +
    '<div class="largo"><label>Produtos fornecidos</label><input name="produtos_fornecidos" placeholder="Ex.: telas, baterias, películas"></div>' +
    '</div><div class="form-acoes"><button class="btn" type="submit">Salvar fornecedor</button></div></form></details>';
  if (lista.length === 0) { el.innerHTML = h + vazio("Nenhum fornecedor cadastrado ainda", "Cadastra o primeiro fornecedor acima."); } else {
  h += '<div class="tabela-wrap"><table><tr><th>Nome / Empresa</th><th>Telefone / WhatsApp</th><th>Produtos</th><th>Compras</th><th></th></tr>' +
    lista.map((f) => {
      const nC = (DB.compras || []).filter((c) => c.fornecedor_id === f.id).length;
      return "<tr><td class='wrap'><strong>" + esc(f.nome) + "</strong>" + (f.empresa ? "<br>" + esc(f.empresa) : "") + "</td><td>" + esc(f.telefone || "") + "<br>" + esc(f.whatsapp || "") + "</td><td>" + esc(f.produtos_fornecidos || "") + "</td><td>" + nC + "</td>" +
        "<td><button class='btn pequeno perigo' onclick=\"excluirRegistro('fornecedores','" + f.id + "','fornecedores')\">Excluir</button></td></tr>";
    }).join("") + "</table></div>";
  el.innerHTML = h;
  }
  $("form-fornecedor").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const { error } = await sb.from("fornecedores").insert({
      nome: f.get("nome").trim(), empresa: f.get("empresa").trim() || null, telefone: f.get("telefone").trim(),
      whatsapp: f.get("whatsapp").trim(), endereco: f.get("endereco").trim(), produtos_fornecidos: f.get("produtos_fornecidos").trim()
    });
    if (error) { msg("Erro ao salvar: " + error.message, "erro"); return; }
    msg("Fornecedor salvo."); await recarregar("fornecedores");
  });
}

// ------------------------- PRODUTOS E ESTOQUE -------------------------
const CATEGORIAS = ["tela", "bateria", "conector", "componente", "capinha", "pelicula", "carregador", "cabo", "fone", "celular seminovo", "outro"];
function renderProdutos() {
  const el = $("mod-produtos");
  const lista = DB.produtos || [];
  const baixos = lista.filter((p) => Number(p.quantidade) <= Number(p.estoque_minimo));
  let h = (baixos.length ? '<div class="aviso">⚠️ Estoque baixo: ' + baixos.map((p) => esc(p.nome)).join(", ") + ".</div>" : "") +
    '<details><summary>＋ Novo produto</summary><form id="form-produto" class="painel"><div class="form-grid">' +
    '<div><label>Nome *</label><input name="nome" required></div>' +
    '<div><label>Categoria *</label><select name="categoria">' + CATEGORIAS.map((c) => "<option>" + c + "</option>").join("") + "</select></div>" +
    '<div><label>Marca</label><input name="marca"></div>' +
    '<div><label>Modelo compatível</label><input name="modelo_compativel"></div>' +
    '<div><label>SKU</label><input name="sku"></div>' +
    '<div><label>Quantidade inicial</label><input name="quantidade" type="number" min="0" value="0"></div>' +
    '<div><label>Estoque mínimo</label><input name="estoque_minimo" type="number" min="0" value="0"></div>' +
    '<div><label>Custo unitário (R$)</label><input name="custo_unitario" type="number" step="0.01" min="0" value="0"></div>' +
    '<div><label>Preço de venda (R$)</label><input name="preco_venda" type="number" step="0.01" min="0" value="0"></div>' +
    '<div><label>Fornecedor</label><select name="fornecedor_id"><option value="">— nenhum —</option>' + (DB.fornecedores || []).map((f) => "<option value='" + f.id + "'>" + esc(f.empresa || f.nome) + "</option>").join("") + "</select></div>" +
    '</div><div class="form-acoes"><button class="btn" type="submit">Salvar produto</button></div></form></details>';
  if (lista.length === 0) { el.innerHTML = h + vazio("Nenhum produto cadastrado ainda", "Cadastra telas, baterias, películas, celulares seminovos e o resto do estoque acima."); } else {
  h += '<div class="tabela-wrap"><table><tr><th>Produto</th><th>Categoria</th><th>Qtd.</th><th>Custo</th><th>Preço</th><th>Margem</th><th></th></tr>' +
    lista.map((p) => {
      const margem = Number(p.preco_venda) > 0 ? (((Number(p.preco_venda) - Number(p.custo_unitario)) / Number(p.preco_venda)) * 100) : 0;
      const baixo = Number(p.quantidade) <= Number(p.estoque_minimo);
      return "<tr><td class='wrap'><strong>" + esc(p.nome) + "</strong>" + (p.marca ? "<br><span style='color:var(--muted)'>" + esc(p.marca) + (p.modelo_compativel ? " · " + esc(p.modelo_compativel) : "") + "</span>" : "") + "</td>" +
        "<td>" + esc(p.categoria) + "</td><td>" + (baixo ? '<span class="tag vermelho">' + p.quantidade + " ⚠</span>" : p.quantidade) + "</td><td>" + BRL(p.custo_unitario) + "</td><td>" + BRL(p.preco_venda) + "</td><td>" + margem.toFixed(0) + "%</td>" +
        "<td><button class='btn pequeno secundario' onclick=\"ajusteEstoquePrompt('" + p.id + "','" + esc(p.nome) + "')\">Ajustar</button> " +
        "<button class='btn pequeno perigo' onclick=\"excluirRegistro('produtos','" + p.id + "','produtos')\">Excluir</button></td></tr>";
    }).join("") + "</table></div>" +
    '<div class="painel"><h3>Histórico de movimentações</h3>' +
    ((DB.estoque_movimentacoes || []).length ? '<div class="tabela-wrap"><table><tr><th>Data</th><th>Produto</th><th>Tipo</th><th>Qtd.</th><th>Origem</th></tr>' +
      (DB.estoque_movimentacoes || []).slice(0, 50).map((m) => "<tr><td>" + fmtData(m.created_at) + "</td><td>" + esc(nomeProduto(m.produto_id)) + "</td><td>" + esc(m.tipo) + "</td><td>" + m.quantidade + "</td><td>" + esc(m.origem_tipo || "") + "</td></tr>").join("") + "</table></div>" : vazio("Sem movimentações ainda", "Entradas de compra e saídas de venda/OS aparecem aqui.")) + "</div>";
  el.innerHTML = h;
  }
  $("form-produto").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const { error } = await sb.from("produtos").insert({
      nome: f.get("nome").trim(), categoria: f.get("categoria"), marca: f.get("marca").trim() || null,
      modelo_compativel: f.get("modelo_compativel").trim() || null, sku: f.get("sku").trim() || null,
      quantidade: parseInt(f.get("quantidade")) || 0, estoque_minimo: parseInt(f.get("estoque_minimo")) || 0,
      custo_unitario: num(f.get("custo_unitario")), preco_venda: num(f.get("preco_venda")),
      fornecedor_id: f.get("fornecedor_id") || null
    });
    if (error) { msg("Erro ao salvar: " + error.message, "erro"); return; }
    msg("Produto salvo."); await recarregar("produtos");
  });
}
async function ajusteEstoquePrompt(produtoId, nome) {
  const qtd = prompt("Ajuste de estoque — " + nome + "\nDigite a quantidade (positivo para entrada, negativo para saída):", "0");
  if (qtd === null) return;
  const delta = parseInt(qtd);
  if (isNaN(delta) || delta === 0) return;
  await ajustarEstoque(produtoId, delta, "ajuste", null, null, "Ajuste manual / inventário");
  msg("Estoque ajustado."); await recarregar("produtos");
}

// excluir genérico (com confirmação)
async function excluirRegistro(tabela, id, modulo) {
  if (!confirm("Excluir este registro? Essa ação não pode ser desfeita.")) return;
  const { error } = await sb.from(tabela).delete().eq("id", id);
  if (error) { msg("Não foi possível excluir: " + error.message + " (pode haver registros ligados a ele).", "erro"); return; }
  await logAcao(tabela, id, "excluir", "");
  msg("Registro excluído."); await recarregar(modulo);
}

// ------------------------- ORDENS DE SERVIÇO -------------------------
const STATUS_OS = ["recebido", "em_diagnostico", "aguardando_aprovacao", "aguardando_peca", "em_reparo", "concluido", "aguardando_retirada", "entregue", "cancelado"];
function renderOS() {
  const el = $("mod-os");
  const lista = DB.ordens_servico || [];
  const clientesOpts = (DB.clientes || []).map((c) => "<option value='" + c.id + "'>" + esc(c.nome) + "</option>").join("");
  const produtosOpts = (DB.produtos || []).map((p) => "<option value='" + p.id + "'>" + esc(p.nome) + " — estoque: " + p.quantidade + " — " + BRL(p.preco_venda) + "</option>").join("");
  let h = '<details><summary>＋ Nova ordem de serviço</summary><form id="form-os" class="painel"><div class="form-grid">' +
    '<div><label>Cliente *</label><select name="cliente_id" required>' + (clientesOpts || "<option value=''>Cadastra um cliente primeiro</option>") + "</select></div>" +
    '<div><label>Telefone</label><input name="telefone" type="tel"></div>' +
    '<div><label>Marca do aparelho</label><input name="marca" placeholder="Ex.: Samsung"></div>' +
    '<div><label>Modelo</label><input name="modelo" placeholder="Ex.: Galaxy A10s"></div>' +
    '<div><label>IMEI / nº de série</label><input name="imei"></div>' +
    '<div><label>Senha de acesso (só se indispensável, com consentimento)</label><input name="senha_acesso"></div>' +
    '<div class="largo"><label>Defeito relatado *</label><textarea name="defeito" required></textarea></div>' +
    '<div class="largo"><label>Diagnóstico técnico</label><textarea name="diagnostico"></textarea></div>' +
    '<div><label>Estado físico na entrada</label><input name="estado_fisico" placeholder="Ex.: tela trincada, sem riscos"></div>' +
    '<div><label>Acessórios recebidos</label><input name="acessorios" placeholder="Ex.: capa, carregador"></div>' +
    '<div class="largo"><label>Serviço solicitado *</label><input name="servico" required placeholder="Ex.: troca de tela"></div>' +
    '<div><label>Peça (do estoque)</label><select id="os-peca-produto"><option value="">— nenhuma —</option>' + produtosOpts + "</select></div>" +
    '<div><label>Qtd. da peça</label><input id="os-peca-qtd" type="number" min="1" value="1"></div>' +
    '<div class="largo"><button type="button" class="btn secundario pequeno" onclick="adicionarPecaOS()">＋ Adicionar peça</button> <span id="os-pecas-lista" style="font-size:14px"></span></div>' +
    '<div><label>Mão de obra (R$)</label><input name="valor_mao_obra" type="number" step="0.01" min="0" value="0" id="os-mao-obra"></div>' +
    '<div><label>Desconto (R$)</label><input name="desconto" type="number" step="0.01" min="0" value="0"></div>' +
    '<div><label>Forma de pagamento</label><select name="forma_pagamento"><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="debito">Cartão de débito</option><option value="credito">Cartão de crédito</option></select></div>' +
    '<div><label>Previsão de entrega</label><input name="previsao_entrega" type="date"></div>' +
    '<div><label>Status inicial</label><select name="status"><option value="recebido">Recebido</option><option value="em_diagnostico">Em diagnóstico</option><option value="aguardando_aprovacao">Aguardando aprovação</option><option value="aguardando_peca">Aguardando peça</option><option value="em_reparo">Em reparo</option><option value="concluido">Concluído</option><option value="aguardando_retirada">Aguardando retirada</option><option value="entregue">Entregue</option></select></div>' +
    '<div class="largo"><label><input type="checkbox" name="pago" style="width:auto"> Pagamento já recebido (serviço já entregue e pago — lança a receita no financeiro e separa os 15% na hora)</label></div>' +
    '</div><div class="form-acoes"><button class="btn" type="submit">Criar OS</button></div></form></details>';
  if (lista.length === 0) { el.innerHTML = h + vazio("Nenhuma ordem de serviço ainda", "Cria a primeira OS acima. O número é automático."); } else {
  h += '<div class="tabela-wrap"><table><tr><th>Nº</th><th>Cliente / Aparelho</th><th>Serviço</th><th>Status</th><th>Total</th><th>Pago</th><th>Ações</th></tr>' +
    lista.map((o) => "<tr><td>#" + o.numero + "</td><td class='wrap'><strong>" + esc(nomeCliente(o.cliente_id)) + "</strong><br>" + esc(o.marca || "") + " " + esc(o.modelo || "") + "<br><span style='color:var(--muted)'>" + fmtData(o.data_entrada) + "</span></td>" +
      "<td class='wrap'>" + esc(o.servico || "") + "</td>" +
      "<td><select onchange=\"mudarStatusOS('" + o.id + "', this.value)\">" + STATUS_OS.map((s) => "<option value='" + s + "'" + (o.status === s ? " selected" : "") + ">" + s.replace(/_/g, " ") + "</option>").join("") + "</select></td>" +
      "<td>" + BRL(o.valor_total) + "</td><td>" + (o.pago ? '<span class="tag verde">Pago</span>' : '<span class="tag amarelo">A receber</span>') + "</td>" +
      "<td style='white-space:normal'>" +
      (!o.pago ? "<button class='btn pequeno' onclick=\"pagarOS('" + o.id + "')\">Confirmar pagamento</button> " : "") +
      "<button class='btn pequeno secundario' onclick=\"imprimirOS('" + o.id + "')\">Imprimir</button> " +
      "<button class='btn pequeno perigo' onclick=\"excluirRegistro('ordens_servico','" + o.id + "','os')\">Excluir</button></td></tr>").join("") + "</table></div>";
  el.innerHTML = h;
  }
  $("form-os").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const mao = num(f.get("valor_mao_obra"));
    const desc = num(f.get("desconto"));
    const pecasValor = osPecasTemp.reduce((s, p) => s + p.preco_unitario * p.quantidade, 0);
    const total = arred(mao + pecasValor - desc);
    const statusIni = f.get("status") || "recebido";
    const jaPago = !!f.get("pago");
    const { data, error } = await sb.from("ordens_servico").insert({
      cliente_id: f.get("cliente_id"), telefone: f.get("telefone").trim(), marca: f.get("marca").trim() || null,
      modelo: f.get("modelo").trim() || null, imei: f.get("imei").trim() || null, senha_acesso: f.get("senha_acesso").trim() || null,
      defeito: f.get("defeito").trim(), diagnostico: f.get("diagnostico").trim() || null,
      estado_fisico: f.get("estado_fisico").trim() || null, acessorios: f.get("acessorios").trim() || null,
      servico: f.get("servico").trim(), valor_mao_obra: mao, valor_pecas: arred(pecasValor), desconto: desc,
      valor_total: total, forma_pagamento: f.get("forma_pagamento"), status: statusIni,
      data_entrada: hojeISO(), data_conclusao: (["concluido", "entregue"].includes(statusIni) ? hojeISO() : null),
      previsao_entrega: f.get("previsao_entrega") || null, pago: jaPago
    }).select().single();
    if (error) { msg("Erro ao criar OS: " + error.message, "erro"); return; }
    for (const p of osPecasTemp) {
      await sb.from("os_pecas").insert({ os_id: data.id, produto_id: p.produto_id, quantidade: p.quantidade, custo_unitario: p.custo_unitario, preco_unitario: p.preco_unitario });
      await ajustarEstoque(p.produto_id, -p.quantidade, "saida_os", "os", data.id, "Peça usada na OS #" + data.numero);
    }
    osPecasTemp = [];
    if (["concluido", "entregue"].includes(statusIni)) await darCarimbo(f.get("cliente_id"), "os", data.id);
    if (jaPago && total > 0) {
      await lancarFinanceiro({
        tipo: "receita", categoria: "Serviços", descricao: "OS #" + data.numero + " — " + (f.get("servico").trim() || ""),
        valor: total, valor_pago: total, forma_pagamento: f.get("forma_pagamento") || "pix",
        local: "caixa", origem_tipo: "os", origem_id: data.id, data: hojeISO(), status: "pago"
      });
      await reservar15(total, "os", data.id, "Reserva 15% — OS #" + data.numero);
    }
    await logAcao("ordens_servico", data.id, "criar", "OS #" + data.numero);
    msg(jaPago ? ("OS #" + data.numero + " criada e pagamento confirmado. Receita lançada e 15% separados para a reserva.") : ("OS #" + data.numero + " criada. Peças baixadas do estoque."));
    await recarregar("os");
  });
}
function adicionarPecaOS() {
  const sel = $("os-peca-produto");
  const qtd = parseInt($("os-peca-qtd").value) || 1;
  if (!sel.value) { msg("Escolhe uma peça do estoque primeiro.", "erro"); return; }
  const p = (DB.produtos || []).find((x) => x.id === sel.value);
  if (!p) return;
  if (Number(p.quantidade) < qtd) { msg("Estoque insuficiente de " + p.nome + " (tem " + p.quantidade + ").", "erro"); return; }
  osPecasTemp.push({ produto_id: p.id, quantidade: qtd, custo_unitario: Number(p.custo_unitario), preco_unitario: Number(p.preco_venda) });
  $("os-pecas-lista").textContent = osPecasTemp.map((x) => nomeProduto(x.produto_id) + " x" + x.quantidade + " (" + BRL(x.preco_unitario * x.quantidade) + ")").join(" · ");
}
async function mudarStatusOS(id, novo) {
  const os = (DB.ordens_servico || []).find((o) => o.id === id);
  const upd = { status: novo };
  if (["concluido", "entregue"].includes(novo) && !os.data_conclusao) upd.data_conclusao = hojeISO();
  const { error } = await sb.from("ordens_servico").update(upd).eq("id", id);
  if (error) { msg("Erro: " + error.message, "erro"); return; }
  if (["concluido", "entregue"].includes(novo)) await darCarimbo(os.cliente_id, "os", id);
  await recarregar("os");
}
async function pagarOS(id) {
  const os = (DB.ordens_servico || []).find((o) => o.id === id);
  if (!os || os.pago) return;
  if (!confirm("Confirmar o recebimento de " + BRL(os.valor_total) + " da OS #" + os.numero + "?\nIsso lança a receita no financeiro e separa 15% para a reserva de capital.")) return;
  try {
    const fin = await lancarFinanceiro({
      tipo: "receita", categoria: "Serviços", descricao: "OS #" + os.numero + " — " + (os.servico || ""),
      valor: os.valor_total, valor_pago: os.valor_total, forma_pagamento: os.forma_pagamento || "pix",
      local: "caixa", origem_tipo: "os", origem_id: os.id, data: hojeISO(), status: "pago"
    });
    await reservar15(os.valor_total, "os", os.id, "Reserva 15% — OS #" + os.numero);
    await sb.from("ordens_servico").update({ pago: true }).eq("id", id);
    if (["concluido", "entregue"].includes(os.status)) await darCarimbo(os.cliente_id, "os", id);
    msg("Pagamento confirmado. Receita lançada e 15% separados para a reserva.");
    await recarregar("os");
  } catch (e) { msg("Erro: " + e.message, "erro"); }
}
function imprimirOS(id) {
  const o = (DB.ordens_servico || []).find((x) => x.id === id);
  if (!o) return;
  const pecas = (DB.os_pecas || []).filter((p) => p.os_id === id);
  $("impressao-os").innerHTML =
    "<div style='font-family:Arial,sans-serif;padding:20px'>" +
    "<h2>iFácil Gestão — Ordem de Serviço #" + o.numero + "</h2>" +
    "<p><strong>Cliente:</strong> " + esc(nomeCliente(o.cliente_id)) + " — " + esc(o.telefone || "") + "<br>" +
    "<strong>Aparelho:</strong> " + esc(o.marca || "") + " " + esc(o.modelo || "") + (o.imei ? " — IMEI: " + esc(o.imei) : "") + "<br>" +
    "<strong>Entrada:</strong> " + fmtData(o.data_entrada) + " &nbsp; <strong>Previsão:</strong> " + fmtData(o.previsao_entrega) + "<br>" +
    "<strong>Defeito relatado:</strong> " + esc(o.defeito || "") + "<br>" +
    "<strong>Diagnóstico:</strong> " + esc(o.diagnostico || "") + "<br>" +
    "<strong>Estado físico:</strong> " + esc(o.estado_fisico || "") + " &nbsp; <strong>Acessórios:</strong> " + esc(o.acessorios || "") + "<br>" +
    "<strong>Serviço:</strong> " + esc(o.servico || "") + "</p>" +
    (pecas.length ? "<p><strong>Peças:</strong><br>" + pecas.map((p) => esc(nomeProduto(p.produto_id)) + " x" + p.quantidade + " — " + BRL(p.preco_unitario * p.quantidade)).join("<br>") + "</p>" : "") +
    "<p><strong>Mão de obra:</strong> " + BRL(o.valor_mao_obra) + "<br><strong>Peças:</strong> " + BRL(o.valor_pecas) + "<br><strong>Desconto:</strong> " + BRL(o.desconto) + "<br><strong>Total:</strong> " + BRL(o.valor_total) + "<br><strong>Pagamento:</strong> " + esc(o.forma_pagamento || "") + " — " + (o.pago ? "Pago" : "A receber") + "</p>" +
    "<br><p>Assinatura do cliente: ___________________________________</p>" +
    "<p style='font-size:12px'>iFácil — Mosqueiro, PA</p></div>";
  window.print();
}

// ------------------------- VENDAS -------------------------
function renderVendas() {
  const el = $("mod-vendas");
  const lista = DB.vendas || [];
  const clientesOpts = "<option value=''>— venda avulsa, sem cliente —</option>" + (DB.clientes || []).map((c) => "<option value='" + c.id + "'>" + esc(c.nome) + "</option>").join("");
  const produtosOpts = (DB.produtos || []).map((p) => "<option value='" + p.id + "'>" + esc(p.nome) + " — estoque: " + p.quantidade + " — " + BRL(p.preco_venda) + "</option>").join("");
  let h = '<details open><summary>＋ Nova venda</summary><form id="form-venda" class="painel"><div class="form-grid">' +
    '<div><label>Cliente (opcional)</label><select name="cliente_id">' + clientesOpts + "</select></div>" +
    '<div><label>Forma de pagamento</label><select name="forma_pagamento"><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="debito">Cartão de débito</option><option value="credito">Cartão de crédito</option></select></div>' +
    '<div><label>Parcelas (só crédito)</label><input name="parcelas" type="number" min="1" value="1"></div>' +
    '<div><label>Desconto (R$)</label><input name="desconto" type="number" step="0.01" min="0" value="0"></div>' +
    '<div><label>Produto</label><select id="venda-produto"><option value="">— escolhe —</option>' + produtosOpts + "</select></div>" +
    '<div><label>Qtd.</label><input id="venda-qtd" type="number" min="1" value="1"></div>' +
    '<div class="largo"><button type="button" class="btn secundario pequeno" onclick="adicionarItemVenda()">＋ Adicionar item</button><div id="venda-itens-lista" style="margin-top:8px"></div></div>' +
    '</div><div class="form-acoes"><button class="btn" type="submit">Confirmar venda</button></div>' +
    '<p style="font-size:13px;color:var(--muted);margin-top:10px">Ao confirmar: baixa o estoque, lança a receita no financeiro e separa 15% para a reserva de capital. No crédito parcelado, o recebimento fica pendente com previsão.</p></form></details>';
  if (lista.length === 0) { el.innerHTML = h + vazio("Nenhuma venda registrada ainda", "A primeira venda aparece aqui com número, lucro bruto e forma de pagamento."); } else {
  h += '<div class="tabela-wrap"><table><tr><th>Nº</th><th>Data</th><th>Cliente</th><th>Pagamento</th><th>Total</th><th>Lucro bruto</th><th></th></tr>' +
    lista.map((v) => "<tr><td>#" + v.numero + "</td><td>" + fmtData(v.data_venda) + "</td><td>" + esc(nomeCliente(v.cliente_id)) + "</td><td>" + esc(v.forma_pagamento || "") + "</td><td>" + BRL(v.valor_total) + "</td><td>" + BRL(v.lucro_bruto) + "</td>" +
      "<td><button class='btn pequeno perigo' onclick=\"excluirVenda('" + v.id + "')\">Excluir</button></td></tr>").join("") + "</table></div>";
  el.innerHTML = h;
  }
  renderItensVenda();
  $("form-venda").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (vendaItens.length === 0) { msg("Adiciona pelo menos um item à venda.", "erro"); return; }
    const f = new FormData(e.target);
    const desc = num(f.get("desconto"));
    const bruto = vendaItens.reduce((s, i) => s + i.preco_unitario * i.quantidade, 0);
    const custo = vendaItens.reduce((s, i) => s + i.custo_unitario * i.quantidade, 0);
    const total = arred(Math.max(0, bruto - desc));
    const forma = f.get("forma_pagamento");
    const parcelas = parseInt(f.get("parcelas")) || 1;
    const aVista = forma !== "credito" || parcelas <= 1;
    try {
      const { data: venda, error } = await sb.from("vendas").insert({
        cliente_id: f.get("cliente_id") || null, desconto: desc, valor_total: total,
        custo_total: arred(custo), lucro_bruto: arred(total - custo),
        forma_pagamento: forma, taxas: 0, data_venda: hojeISO()
      }).select().single();
      if (error) throw error;
      for (const i of vendaItens) {
        await sb.from("venda_itens").insert({ venda_id: venda.id, produto_id: i.produto_id, quantidade: i.quantidade, preco_unitario: i.preco_unitario, custo_unitario: i.custo_unitario });
        await ajustarEstoque(i.produto_id, -i.quantidade, "saida_venda", "venda", venda.id, "Venda #" + venda.numero);
      }
      const fin = await lancarFinanceiro({
        tipo: "receita", categoria: "Vendas", descricao: "Venda #" + venda.numero,
        valor: total, valor_pago: aVista ? total : 0, forma_pagamento: forma, local: "caixa",
        origem_tipo: "venda", origem_id: venda.id, data: hojeISO(),
        status: aVista ? "pago" : "pendente", parcelas,
        previsao_recebimento: aVista ? null : somaDias(hojeISO(), 30)
      });
      if (aVista) {
        await reservar15(total, "venda", venda.id, "Reserva 15% — Venda #" + venda.numero);
        if (venda.cliente_id) await darCarimbo(venda.cliente_id, "venda", venda.id);
      }
      vendaItens = [];
      await logAcao("vendas", venda.id, "criar", "Venda #" + venda.numero + " — " + BRL(total));
      msg("Venda #" + venda.numero + " confirmada. Estoque baixado, receita lançada" + (aVista ? " e 15% separados para a reserva." : " (recebimento pendente, sem reserva até receber)."));
      await recarregar("vendas");
    } catch (err) { msg("Erro: " + err.message, "erro"); }
  });
}
function renderItensVenda() {
  const el = $("venda-itens-lista");
  if (!el) return;
  if (vendaItens.length === 0) { el.innerHTML = "<span style='color:var(--muted)'>Nenhum item ainda.</span>"; return; }
  const total = vendaItens.reduce((s, i) => s + i.preco_unitario * i.quantidade, 0);
  el.innerHTML = vendaItens.map((i, idx) => "<div class='dre-linha'><span>" + esc(nomeProduto(i.produto_id)) + " x" + i.quantidade + "</span><span>" + BRL(i.preco_unitario * i.quantidade) + " <button class='btn pequeno perigo' type='button' onclick='removerItemVenda(" + idx + ")'>x</button></span></div>").join("") +
    "<div class='dre-linha total'><span>Total</span><span>" + BRL(total) + "</span></div>";
}
function adicionarItemVenda() {
  const sel = $("venda-produto");
  const qtd = parseInt($("venda-qtd").value) || 1;
  if (!sel.value) { msg("Escolhe um produto primeiro.", "erro"); return; }
  const p = (DB.produtos || []).find((x) => x.id === sel.value);
  if (!p) return;
  if (Number(p.quantidade) < qtd) { msg("Estoque insuficiente de " + p.nome + " (tem " + p.quantidade + ").", "erro"); return; }
  vendaItens.push({ produto_id: p.id, quantidade: qtd, preco_unitario: Number(p.preco_venda), custo_unitario: Number(p.custo_unitario) });
  renderItensVenda();
}
function removerItemVenda(idx) { vendaItens.splice(idx, 1); renderItensVenda(); }
async function excluirVenda(id) {
  if (!confirm("Excluir esta venda? O estoque NÃO volta sozinho — ajusta o estoque em Produtos se precisar.")) return;
  await sb.from("venda_itens").delete().eq("venda_id", id);
  const { error } = await sb.from("vendas").delete().eq("id", id);
  if (error) { msg("Erro: " + error.message, "erro"); return; }
  msg("Venda excluída."); await recarregar("vendas");
}

// ------------------------- COMPRAS -------------------------
function renderCompras() {
  const el = $("mod-compras");
  const lista = DB.compras || [];
  const fornOpts = (DB.fornecedores || []).map((f) => "<option value='" + f.id + "'>" + esc(f.empresa || f.nome) + "</option>").join("");
  const produtosOpts = (DB.produtos || []).map((p) => "<option value='" + p.id + "'>" + esc(p.nome) + " — custo atual: " + BRL(p.custo_unitario) + "</option>").join("");
  let h = '<details open><summary>＋ Nova compra</summary><form id="form-compra" class="painel"><div class="form-grid">' +
    '<div><label>Fornecedor *</label><select name="fornecedor_id" required>' + (fornOpts || "<option value=''>Cadastra um fornecedor primeiro</option>") + "</select></div>" +
    '<div><label>Frete (R$)</label><input name="frete" type="number" step="0.01" min="0" value="0"></div>' +
    '<div><label>Despesas adicionais (R$)</label><input name="despesas_adicionais" type="number" step="0.01" min="0" value="0"></div>' +
    '<div><label>Forma de pagamento</label><select name="forma_pagamento"><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="debito">Cartão de débito</option><option value="credito">Cartão de crédito</option><option value="boleto">Boleto</option></select></div>' +
    '<div><label>Produto</label><select id="compra-produto"><option value="">— escolhe —</option>' + produtosOpts + "</select></div>" +
    '<div><label>Qtd.</label><input id="compra-qtd" type="number" min="1" value="1"></div>' +
    '<div><label>Custo unitário (R$)</label><input id="compra-custo" type="number" step="0.01" min="0" value="0"></div>' +
    '<div class="largo"><button type="button" class="btn secundario pequeno" onclick="adicionarItemCompra()">＋ Adicionar item</button><div id="compra-itens-lista" style="margin-top:8px"></div></div>' +
    '</div><div class="form-acoes"><button class="btn" type="submit">Confirmar compra</button></div>' +
    '<p style="font-size:13px;color:var(--muted);margin-top:10px">Ao confirmar, o estoque aumenta. A compra aparece no financeiro como investimento em estoque — ela vira custo (CMV) só quando o produto é vendido.</p></form></details>';
  if (lista.length === 0) { el.innerHTML = h + vazio("Nenhuma compra registrada ainda", "A primeira compra aparece aqui com fornecedor e valor total."); } else {
  h += '<div class="tabela-wrap"><table><tr><th>Data</th><th>Fornecedor</th><th>Pagamento</th><th>Frete + extras</th><th>Total</th></tr>' +
    lista.map((c) => "<tr><td>" + fmtData(c.data_compra) + "</td><td>" + esc(nomeFornecedor(c.fornecedor_id)) + "</td><td>" + esc(c.forma_pagamento || "") + "</td><td>" + BRL((Number(c.frete) || 0) + (Number(c.despesas_adicionais) || 0)) + "</td><td>" + BRL(c.valor_total) + "</td></tr>").join("") + "</table></div>";
  el.innerHTML = h;
  }
  renderItensCompra();
  $("form-compra").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (compraItens.length === 0) { msg("Adiciona pelo menos um item à compra.", "erro"); return; }
    const f = new FormData(e.target);
    const frete = num(f.get("frete")), extras = num(f.get("despesas_adicionais"));
    const itensTotal = compraItens.reduce((s, i) => s + i.custo_unitario * i.quantidade, 0);
    const total = arred(itensTotal + frete + extras);
    try {
      const { data: compra, error } = await sb.from("compras").insert({
        fornecedor_id: f.get("fornecedor_id"), frete, despesas_adicionais: extras,
        valor_total: total, forma_pagamento: f.get("forma_pagamento"), data_compra: hojeISO()
      }).select().single();
      if (error) throw error;
      for (const i of compraItens) {
        await sb.from("compra_itens").insert({ compra_id: compra.id, produto_id: i.produto_id, quantidade: i.quantidade, custo_unitario: i.custo_unitario });
        await ajustarEstoque(i.produto_id, i.quantidade, "entrada", "compra", compra.id, "Compra de " + nomeFornecedor(compra.fornecedor_id));
        const p = (DB.produtos || []).find((x) => x.id === i.produto_id);
        if (p) await sb.from("produtos").update({ custo_unitario: i.custo_unitario }).eq("id", i.produto_id);
      }
      await lancarFinanceiro({
        tipo: "despesa", categoria: "Compra de mercadorias", descricao: "Compra — " + nomeFornecedor(compra.fornecedor_id),
        valor: total, valor_pago: total, forma_pagamento: f.get("forma_pagamento"), local: "banco",
        origem_tipo: "compra", origem_id: compra.id, data: hojeISO(), status: "pago"
      });
      compraItens = [];
      msg("Compra confirmada. Estoque atualizado.");
      await recarregar("compras");
    } catch (err) { msg("Erro: " + err.message, "erro"); }
  });
}
function renderItensCompra() {
  const el = $("compra-itens-lista");
  if (!el) return;
  if (compraItens.length === 0) { el.innerHTML = "<span style='color:var(--muted)'>Nenhum item ainda.</span>"; return; }
  const total = compraItens.reduce((s, i) => s + i.custo_unitario * i.quantidade, 0);
  el.innerHTML = compraItens.map((i, idx) => "<div class='dre-linha'><span>" + esc(nomeProduto(i.produto_id)) + " x" + i.quantidade + " @ " + BRL(i.custo_unitario) + "</span><span>" + BRL(i.custo_unitario * i.quantidade) + " <button class='btn pequeno perigo' type='button' onclick='removerItemCompra(" + idx + ")'>x</button></span></div>").join("") +
    "<div class='dre-linha total'><span>Itens</span><span>" + BRL(total) + "</span></div>";
}
function adicionarItemCompra() {
  const sel = $("compra-produto");
  const qtd = parseInt($("compra-qtd").value) || 1;
  const custo = num($("compra-custo").value);
  if (!sel.value) { msg("Escolhe um produto primeiro.", "erro"); return; }
  compraItens.push({ produto_id: sel.value, quantidade: qtd, custo_unitario: custo });
  renderItensCompra();
}
function removerItemCompra(idx) { compraItens.splice(idx, 1); renderItensCompra(); }

// ------------------------- FINANCEIRO -------------------------
function renderFinanceiro() {
  const el = $("mod-financeiro");
  const fin = DB.financeiro || [];
  const caixa = fin.filter((f) => f.local === "caixa").reduce((s, f) => s + (f.tipo === "receita" || f.tipo === "aporte" ? (Number(f.valor_pago) || 0) : -(Number(f.valor_pago) || 0)), 0);
  const banco = fin.filter((f) => f.local === "banco").reduce((s, f) => s + (f.tipo === "receita" || f.tipo === "aporte" ? (Number(f.valor_pago) || 0) : -(Number(f.valor_pago) || 0)), 0);
  let h = '<div class="cards">' +
    '<div class="card"><small>Caixa físico</small><strong>' + BRL(caixa) + "</strong></div>" +
    '<div class="card"><small>Conta bancária</small><strong>' + BRL(banco) + "</strong></div>" +
    '<div class="card"><small>Total disponível</small><strong>' + BRL(caixa + banco) + "</strong></div></div>" +
    '<details><summary>＋ Novo lançamento manual</summary><form id="form-fin" class="painel"><div class="form-grid">' +
    '<div><label>Tipo *</label><select name="tipo"><option value="receita">Receita</option><option value="despesa">Despesa</option><option value="retirada">Retirada do proprietário</option><option value="aporte">Aporte pessoal</option><option value="transferencia">Transferência interna</option></select></div>' +
    '<div><label>Categoria *</label><input name="categoria" required list="cats-fin" placeholder="Ex.: aluguel, internet, energia"></div>' +
    '<datalist id="cats-fin"><option value="Serviços"></option><option value="Vendas"></option><option value="Aluguel"></option><option value="Internet"></option><option value="Energia"></option><option value="Compra de materiais"></option><option value="Transporte"></option><option value="Taxas"></option><option value="Manutenção"></option><option value="Fidelidade"></option><option value="Outras despesas"></option></datalist>' +
    '<div class="largo"><label>Descrição</label><input name="descricao"></div>' +
    '<div><label>Valor (R$) *</label><input name="valor" type="number" step="0.01" min="0.01" required></div>' +
    '<div><label>Forma de pagamento</label><select name="forma_pagamento"><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="debito">Débito</option><option value="credito">Crédito</option></select></div>' +
    '<div><label>Local</label><select name="local"><option value="caixa">Caixa físico</option><option value="banco">Conta bancária</option></select></div>' +
    '<div><label>Data</label><input name="data" type="date" value="' + hojeISO() + '"></div>' +
    '<div><label>Vencimento (se a prazo)</label><input name="vencimento" type="date"></div>' +
    '<div><label>Status</label><select name="status"><option value="pago">Pago</option><option value="pendente">Pendente</option></select></div>' +
    '<div class="largo"><label><input type="checkbox" name="pessoal" style="width:auto"> Movimentação pessoal (não entra na DRE nem no resultado da empresa)</label></div>' +
    '</div><div class="form-acoes"><button class="btn" type="submit">Salvar lançamento</button></div>' +
    '<p style="font-size:13px;color:var(--muted);margin-top:10px">Retiradas, aportes e transferências nunca entram como despesa operacional. A reserva de 15% só é separada nos recebimentos de venda e serviço — não em aportes, empréstimos ou transferências.</p></form></details>';
  const pendentes = fin.filter((f) => f.status !== "pago");
  if (pendentes.length) {
    h += '<div class="painel"><h3>⏰ Contas a pagar e receber</h3><div class="tabela-wrap"><table><tr><th>Vencimento</th><th>Descrição</th><th>Valor</th><th>Recebido/Pago</th><th>Falta</th><th></th></tr>' +
      pendentes.map((f) => "<tr><td>" + fmtData(f.vencimento || f.data) + "</td><td class='wrap'>" + esc(f.descricao || f.categoria) + " <span class='tag " + (f.tipo === "receita" ? "verde" : "vermelho") + "'>" + esc(f.tipo) + "</span></td><td>" + BRL(f.valor) + "</td><td>" + BRL(f.valor_pago) + "</td><td><strong>" + BRL((Number(f.valor) || 0) - (Number(f.valor_pago) || 0)) + "</strong></td>" +
        "<td><button class='btn pequeno' onclick=\"baixarRecebimento('" + f.id + "')\">Baixar recebimento/pagamento</button></td></tr>").join("") + "</table></div></div>";
  }
  if (fin.length === 0) { el.innerHTML = h + vazio("Sem lançamentos financeiros ainda", "Vendas e OS pagas geram lançamentos sozinhas. Lançamentos manuais entram pelo formulário acima."); } else {
  h += '<div class="tabela-wrap"><table><tr><th>Data</th><th>Tipo</th><th>Categoria</th><th>Descrição</th><th>Valor</th><th>Status</th><th>Local</th><th></th></tr>' +
    fin.slice(0, 100).map((f) => "<tr><td>" + fmtData(f.data) + "</td><td><span class='tag " + (f.tipo === "receita" ? "verde" : f.tipo === "despesa" ? "vermelho" : "azul") + "'>" + esc(f.tipo) + "</span>" + (f.pessoal ? ' <span class="tag">pessoal</span>' : "") + "</td><td>" + esc(f.categoria) + "</td><td class='wrap'>" + esc(f.descricao || "") + "</td><td>" + BRL(f.valor) + "</td><td>" + esc(f.status) + "</td><td>" + esc(f.local) + "</td>" +
      "<td style='white-space:normal'>" + (f.tipo === "receita" && f.status === "pago" ? "<button class='btn pequeno secundario' onclick=\"reembolsar('" + f.id + "')\">Reembolsar</button> " : "") +
      "<button class='btn pequeno perigo' onclick=\"excluirRegistro('financeiro','" + f.id + "','financeiro')\">Excluir</button></td></tr>").join("") + "</table></div>";
  el.innerHTML = h;
  }
  $("form-fin").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const tipo = f.get("tipo");
    const valor = num(f.get("valor"));
    const status = f.get("status");
    const { error } = await sb.from("financeiro").insert({
      tipo, categoria: f.get("categoria").trim(), descricao: f.get("descricao").trim() || null,
      valor, valor_pago: status === "pago" ? valor : 0, forma_pagamento: f.get("forma_pagamento"),
      local: f.get("local"), origem_tipo: "manual", data: f.get("data") || hojeISO(),
      vencimento: f.get("vencimento") || null, status, pessoal: !!f.get("pessoal")
    });
    if (error) { msg("Erro ao salvar: " + error.message, "erro"); return; }
    msg("Lançamento salvo."); await recarregar("financeiro");
  });
}
async function baixarRecebimento(id) {
  const f = (DB.financeiro || []).find((x) => x.id === id);
  if (!f) return;
  const falta = arred((Number(f.valor) || 0) - (Number(f.valor_pago) || 0));
  const entrada = prompt("Baixar " + (f.tipo === "receita" ? "recebimento" : "pagamento") + " — falta " + BRL(falta) + ".\nDigite o valor recebido/pago agora (R$):", String(falta).replace(".", ","));
  if (entrada === null) return;
  const valor = num(entrada);
  if (valor <= 0 || valor > falta + 0.001) { msg("Valor inválido.", "erro"); return; }
  const novoPago = arred((Number(f.valor_pago) || 0) + valor);
  const novoStatus = novoPago >= (Number(f.valor) || 0) - 0.001 ? "pago" : "parcial";
  const { error } = await sb.from("financeiro").update({ valor_pago: novoPago, status: novoStatus }).eq("id", id);
  if (error) { msg("Erro: " + error.message, "erro"); return; }
  // Reserva de 15% proporcional a cada recebimento de venda/serviço
  if (f.tipo === "receita" && (f.origem_tipo === "venda" || f.origem_tipo === "os") && !f.pessoal) {
    await reservar15(valor, f.origem_tipo, f.origem_id, "Reserva 15% — recebimento parcial");
    if (novoStatus === "pago" && f.origem_tipo === "venda") {
      const v = (DB.vendas || []).find((x) => x.id === f.origem_id);
      if (v && v.cliente_id) await darCarimbo(v.cliente_id, "venda", v.id);
    }
  }
  msg("Baixa registrada" + (novoStatus === "pago" ? " — conta quitada." : " — parcial."));
  await recarregar("financeiro");
}
async function reembolsar(id) {
  const f = (DB.financeiro || []).find((x) => x.id === id);
  if (!f) return;
  if (!confirm("Reembolsar " + BRL(f.valor_pago) + " de \"" + (f.descricao || f.categoria) + "\"?\nIsso cria uma despesa de reembolso e estorna 15% da reserva.")) return;
  await lancarFinanceiro({
    tipo: "despesa", categoria: "Reembolso", descricao: "Reembolso — " + (f.descricao || f.categoria),
    valor: f.valor_pago, valor_pago: f.valor_pago, forma_pagamento: f.forma_pagamento, local: f.local,
    origem_tipo: "reembolso", origem_id: f.id, data: hojeISO(), status: "pago"
  });
  if ((f.origem_tipo === "venda" || f.origem_tipo === "os") && !f.pessoal) await estornarReserva(f.valor_pago, f.origem_tipo, f.origem_id, "Estorno 15% — reembolso");
  msg("Reembolso registrado e reserva estornada.");
  await recarregar("financeiro");
}

// ------------------------- RESERVAS -------------------------
function renderReservas() {
  const el = $("mod-reservas");
  const res = DB.reservas || [];
  const movs = DB.reserva_movimentacoes || [];
  // Saldo = soma das movimentações (fonte da verdade); o saldo gravado já
  // ficou zerado/errado antes e não é confiável sozinho.
  const get = (t) => {
    const row = res.find((r) => r.tipo === t) || { saldo: 0, meta: null };
    const movsT = movs.filter((m) => m.reserva_tipo === t);
    const saldoCalc = movsT.length
      ? arred(movsT.reduce((s, m) => s + (m.tipo === "deposito" ? Number(m.valor) : -Number(m.valor)), 0))
      : (Number(row.saldo) || 0);
    return { ...row, saldo: saldoCalc };
  };
  const cards = [["capital", "Reserva de capital e mercadorias", "15% de cada recebimento de venda/serviço, automático. Para comprar celulares, acessórios, peças e componentes."], ["expansao", "Reserva de expansão", "Para a reforma e implantação da futura loja física da iFácil. Sem percentual obrigatório."], ["seguranca", "Reserva de segurança", "Para imprevistos e proteção financeira da empresa. Sem percentual obrigatório."]];
  let h = '<div class="info">A reserva de capital <strong>não é despesa nem lucro</strong> — é dinheiro separado para comprar mercadoria. Ela aparece aqui e na DRE, separada do resultado.</div><div class="cards">' +
    cards.map(([t, nome, desc]) => {
      const r = get(t);
      const pct = r.meta ? Math.min(100, Math.round((Number(r.saldo) / Number(r.meta)) * 100)) : null;
      return '<div class="card azul"><small>' + nome + '</small><strong>' + BRL(r.saldo) + '</strong><div class="detalhe">' + desc + "</div>" +
        (pct !== null ? "<div class='detalhe'>Meta: " + BRL(r.meta) + " — " + pct + "%</div>" : "<div class='detalhe'>Sem meta definida</div>") + "</div>";
    }).join("") + "</div>" +
    '<details><summary>＋ Depósito ou retirada manual</summary><form id="form-reserva" class="painel"><div class="form-grid">' +
    '<div><label>Reserva</label><select name="reserva_tipo"><option value="capital">Capital e mercadorias</option><option value="expansao">Expansão</option><option value="seguranca">Segurança</option></select></div>' +
    '<div><label>Tipo</label><select name="tipo"><option value="deposito">Depósito</option><option value="retirada">Retirada</option></select></div>' +
    '<div><label>Valor (R$)</label><input name="valor" type="number" step="0.01" min="0.01" required></div>' +
    '<div><label>Descrição</label><input name="descricao" placeholder="Ex.: depósito mensal para a loja"></div>' +
    '</div><div class="form-acoes"><button class="btn" type="submit">Registrar</button></div></form></details>' +
    '<details><summary>Definir metas das reservas</summary><form id="form-metas" class="painel"><div class="form-grid">' +
    '<div><label>Meta — Capital (R$)</label><input name="meta_capital" type="number" step="0.01" min="0" value="' + (get("capital").meta || "") + '"></div>' +
    '<div><label>Meta — Expansão (R$)</label><input name="meta_expansao" type="number" step="0.01" min="0" value="' + (get("expansao").meta || "") + '"></div>' +
    '<div><label>Meta — Segurança (R$)</label><input name="meta_seguranca" type="number" step="0.01" min="0" value="' + (get("seguranca").meta || "") + '"></div>' +
    '</div><div class="form-acoes"><button class="btn" type="submit">Salvar metas</button></div></form></details>';
  if (movs.length === 0) { el.innerHTML = h + vazio("Sem movimentações de reserva ainda", "A reserva de capital cresce sozinha a cada recebimento. Depósitos manuais entram pelo formulário acima."); } else {
  h += '<div class="painel"><h3>Movimentações</h3><div class="tabela-wrap"><table><tr><th>Data</th><th>Reserva</th><th>Tipo</th><th>Valor</th><th>Origem / Descrição</th></tr>' +
    movs.slice(0, 100).map((m) => "<tr><td>" + fmtData(m.created_at) + "</td><td>" + esc(m.reserva_tipo) + "</td><td>" + esc(m.tipo) + "</td><td>" + BRL(m.valor) + "</td><td class='wrap'>" + esc(m.descricao || m.origem_tipo || "") + "</td></tr>").join("") + "</table></div></div>";
  el.innerHTML = h;
  }
  $("form-reserva").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const tipoRes = f.get("reserva_tipo"), tipo = f.get("tipo"), valor = num(f.get("valor"));
    const atual = get(tipoRes);
    const novoSaldo = arred((Number(atual.saldo) || 0) + (tipo === "deposito" ? valor : -valor));
    if (novoSaldo < 0) { msg("Saldo insuficiente nessa reserva.", "erro"); return; }
    await sb.from("reserva_movimentacoes").insert({ reserva_tipo: tipoRes, tipo, valor, origem_tipo: "manual", descricao: f.get("descricao").trim() || null });
    await sb.from("reservas").update({ saldo: novoSaldo, updated_at: new Date().toISOString() }).eq("tipo", tipoRes);
    msg("Movimentação registrada."); await recarregar("reservas");
  });
  $("form-metas").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    for (const [campo, tipo] of [["meta_capital", "capital"], ["meta_expansao", "expansao"], ["meta_seguranca", "seguranca"]]) {
      const v = f.get(campo);
      if (v !== "" && v !== null) await sb.from("reservas").update({ meta: num(v) }).eq("tipo", tipo);
    }
    msg("Metas salvas."); await recarregar("reservas");
  });
}

// ------------------------- FIDELIDADE -------------------------
const PREMIOS = ["Película grátis", "Limpeza + check-up grátis", "10% off na próxima troca de tela"];
function renderFidelidade() {
  const el = $("mod-fidelidade");
  const clientes = DB.clientes || [];
  let h = '<div class="info">Regra: <strong>1 carimbo por OS concluída ou venda paga</strong>. Com <strong>5 carimbos</strong>, o cliente ganha 1 prêmio. No resgate, o custo real entra no financeiro como despesa de fidelidade — e se o prêmio for película, baixa 1 unidade do estoque.</div>';
  if (clientes.length === 0) { el.innerHTML = h + vazio("Nenhum cliente ainda", "Cadastra clientes no módulo Clientes para os cartões aparecerem aqui."); return; }
  h += '<div class="tabela-wrap"><table><tr><th>Cliente</th><th>Cartão</th><th>Prêmios</th><th>Ações</th></tr>' +
    clientes.map((c) => {
      const f = (DB.fidelidade || []).find((x) => x.cliente_id === c.id);
      const car = f ? Number(f.carimbos) : 0, prem = f ? Number(f.premios_disponiveis) : 0;
      const estrelas = [1, 2, 3, 4, 5].map((i) => '<span class="' + (i <= car ? "acesa" : "apagada") + '">★</span>').join("");
      const wa = c.whatsapp ? "https://wa.me/55" + c.whatsapp.replace(/\D/g, "") : "";
      return "<tr><td class='wrap'><strong>" + esc(c.nome) + "</strong></td><td><span class='estrelas'>" + estrelas + "</span><br><small style='color:var(--muted)'>" + car + "/5 carimbos</small></td>" +
        "<td>" + (prem > 0 ? '<span class="tag verde">' + prem + " disponível(is)</span>" : "—") + "</td>" +
        "<td style='white-space:normal'><button class='btn pequeno secundario' onclick=\"carimboManual('" + c.id + "')\">＋ Carimbo manual</button> " +
        (prem > 0 ? "<button class='btn pequeno' onclick=\"resgatarPremio('" + c.id + "')\">Resgatar prêmio</button> " : "") +
        (wa ? "<a class='btn pequeno secundario' style='text-decoration:none;display:inline-block' target='_blank' href='" + wa + "'>WhatsApp</a>" : "") + "</td></tr>";
    }).join("") + "</table></div>" +
    '<div class="painel"><h3>Histórico</h3>' +
    ((DB.fidelidade_movimentacoes || []).length ? '<div class="tabela-wrap"><table><tr><th>Data</th><th>Cliente</th><th>Tipo</th><th>Prêmio</th><th>Custo</th></tr>' +
      (DB.fidelidade_movimentacoes || []).slice(0, 50).map((m) => "<tr><td>" + fmtData(m.created_at) + "</td><td>" + esc(nomeCliente(m.cliente_id)) + "</td><td>" + esc(m.tipo) + "</td><td>" + esc(m.premio || "") + "</td><td>" + BRL(m.custo) + "</td></tr>").join("") + "</table></div>" : vazio("Sem carimbos ou resgates ainda", "")) + "</div>";
  el.innerHTML = h;
}
async function carimboManual(clienteId) {
  if (!confirm("Dar 1 carimbo manual no balcão para " + nomeCliente(clienteId) + "?")) return;
  const tempId = "manual-" + Date.now();
  await sb.from("fidelidade_movimentacoes").insert({ cliente_id: clienteId, tipo: "carimbo", origem_tipo: "manual", origem_id: null, });
  let fid = (DB.fidelidade || []).find((f) => f.cliente_id === clienteId);
  let carimbos = (fid ? Number(fid.carimbos) : 0) + 1;
  let premios = fid ? Number(fid.premios_disponiveis) : 0;
  while (carimbos >= 5) { carimbos -= 5; premios += 1; }
  if (fid) await sb.from("fidelidade").update({ carimbos, premios_disponiveis: premios, updated_at: new Date().toISOString() }).eq("cliente_id", clienteId);
  else await sb.from("fidelidade").insert({ cliente_id: clienteId, carimbos, premios_disponiveis: premios });
  msg("Carimbo registrado."); await recarregar("fidelidade");
}
async function resgatarPremio(clienteId) {
  const fid = (DB.fidelidade || []).find((f) => f.cliente_id === clienteId);
  if (!fid || Number(fid.premios_disponiveis) <= 0) { msg("Esse cliente não tem prêmio disponível.", "erro"); return; }
  const premio = prompt("Qual prêmio vai resgatar?\n1 — Película grátis\n2 — Limpeza + check-up grátis\n3 — 10% off na próxima troca de tela\nDigite 1, 2 ou 3:", "1");
  if (!premio || !["1", "2", "3"].includes(premio.trim())) return;
  const nomePremio = PREMIOS[parseInt(premio.trim()) - 1];
  const custoStr = prompt("Custo real desse prêmio para a loja (R$) — ex.: película custa quanto?", "0");
  if (custoStr === null) return;
  const custo = num(custoStr);
  await sb.from("fidelidade_movimentacoes").insert({ cliente_id: clienteId, tipo: "resgate", origem_tipo: "manual", premio: nomePremio, custo });
  await sb.from("fidelidade").update({ premios_disponiveis: Number(fid.premios_disponiveis) - 1, updated_at: new Date().toISOString() }).eq("cliente_id", clienteId);
  if (custo > 0) {
    await lancarFinanceiro({ tipo: "despesa", categoria: "Fidelidade", descricao: "Prêmio fidelidade — " + nomePremio + " (" + nomeCliente(clienteId) + ")", valor: custo, valor_pago: custo, forma_pagamento: "dinheiro", local: "caixa", origem_tipo: "fidelidade", data: hojeISO(), status: "pago" });
  }
  if (nomePremio === "Película grátis") {
    const pel = (DB.produtos || []).find((p) => p.categoria === "pelicula" && Number(p.quantidade) > 0);
    if (pel) await ajustarEstoque(pel.id, -1, "saida_venda", "fidelidade", null, "Prêmio fidelidade — película");
    else msg("Atenção: não há película em estoque para baixar.", "erro");
  }
  msg("Prêmio resgatado: " + nomePremio + ".");
  await recarregar("fidelidade");
}

// ------------------------- DRE GERENCIAL -------------------------
function dreDoMes(mesAAAAMM) {
  const ini = mesAAAAMM + "-01";
  const fim = new Date(Number(mesAAAAMM.slice(0, 4)), Number(mesAAAAMM.slice(5, 7)), 0).toISOString().slice(0, 10);
  const fin = DB.financeiro || [];
  const recBruta = fin.filter((f) => f.tipo === "receita" && !f.pessoal && noPeriodo(f.data, ini, fim)).reduce((s, f) => s + (Number(f.valor_pago) || 0), 0);
  const taxas = fin.filter((f) => f.tipo === "receita" && !f.pessoal && noPeriodo(f.data, ini, fim)).reduce((s, f) => s + (Number(f.taxa) || 0), 0);
  const recLiq = arred(recBruta - taxas);
  const custoServ = (DB.ordens_servico || []).filter((o) => o.pago && noPeriodo(o.data_conclusao || o.data_entrada, ini, fim)).reduce((s, o) => s + (Number(o.valor_pecas) || 0), 0);
  const cmv = (DB.vendas || []).filter((v) => noPeriodo(v.data_venda, ini, fim)).reduce((s, v) => s + (Number(v.custo_total) || 0), 0);
  const lucroBruto = arred(recLiq - custoServ - cmv);
  const despOp = fin.filter((f) => f.tipo === "despesa" && !f.pessoal && f.origem_tipo !== "compra" && noPeriodo(f.data, ini, fim)).reduce((s, f) => s + (Number(f.valor_pago) || 0), 0);
  const resOp = arred(lucroBruto - despOp);
  const retiradas = fin.filter((f) => f.tipo === "retirada" && noPeriodo(f.data, ini, fim)).reduce((s, f) => s + (Number(f.valor_pago) || 0), 0);
  const aportes = fin.filter((f) => f.tipo === "aporte" && noPeriodo(f.data, ini, fim)).reduce((s, f) => s + (Number(f.valor_pago) || 0), 0);
  const comprasEstoque = fin.filter((f) => f.tipo === "despesa" && f.origem_tipo === "compra" && noPeriodo(f.data, ini, fim)).reduce((s, f) => s + (Number(f.valor_pago) || 0), 0);
  const reservaMes = (DB.reserva_movimentacoes || []).filter((m) => m.tipo === "deposito" && m.reserva_tipo === "capital" && noPeriodo(m.created_at, ini, fim)).reduce((s, m) => s + (Number(m.valor) || 0), 0);
  return { recBruta: arred(recBruta), taxas: arred(taxas), recLiq, custoServ: arred(custoServ), cmv: arred(cmv), lucroBruto, despOp: arred(despOp), resOp, resultado: resOp, retiradas: arred(retiradas), aportes: arred(aportes), comprasEstoque: arred(comprasEstoque), reservaMes: arred(reservaMes) };
}
function renderDRE() {
  const el = $("mod-dre");
  const agora = new Date();
  if (!MES_DRE) MES_DRE = agora.getFullYear() + "-" + String(agora.getMonth() + 1).padStart(2, "0");
  const d = dreDoMes(MES_DRE);
  const cmp = MES_DRE_CMP ? dreDoMes(MES_DRE_CMP) : null;
  const linha = (rotulo, valor, cls, cmpVal) => "<div class='dre-linha" + (cls ? " " + cls : "") + "'><span>" + rotulo + "</span><span class='" + (valor < 0 ? "negativo" : valor > 0 ? "positivo" : "") + "'>" + BRL(valor) + (cmpVal !== undefined && cmpVal !== null ? " <small style='color:var(--muted)'>(" + BRL(cmpVal) + ")</small>" : "") + "</span></div>";
  el.innerHTML =
    '<div class="filtros"><label style="margin:0">Mês: <input type="month" id="dre-mes" value="' + MES_DRE + '" style="width:auto"></label>' +
    '<label style="margin:0">Comparar com: <input type="month" id="dre-mes-cmp" value="' + MES_DRE_CMP + '" style="width:auto"></label>' +
    '<button class="btn pequeno" onclick="aplicarDRE()">Ver DRE</button></div>' +
    '<div class="painel"><h3>DRE Gerencial — ' + MES_DRE.slice(5, 7) + "/" + MES_DRE.slice(0, 4) + (cmp ? " (comparação entre parênteses: " + MES_DRE_CMP.slice(5, 7) + "/" + MES_DRE_CMP.slice(0, 4) + ")" : "") + "</h3>" +
    linha("1. Receita bruta", d.recBruta, "", cmp && cmp.recBruta) +
    linha("2. Deduções e taxas", -d.taxas, "", cmp && -cmp.taxas) +
    linha("3. Receita líquida", d.recLiq, "total", cmp && cmp.recLiq) +
    linha("4. Custos dos serviços (peças de OS)", -d.custoServ, "", cmp && -cmp.custoServ) +
    linha("5. Custos das mercadorias vendidas (CMV)", -d.cmv, "", cmp && -cmp.cmv) +
    linha("6. Lucro bruto", d.lucroBruto, "total", cmp && cmp.lucroBruto) +
    linha("7. Despesas operacionais", -d.despOp, "", cmp && -cmp.despOp) +
    linha("8. Resultado operacional", d.resOp, "total", cmp && cmp.resOp) +
    linha("9. Resultado líquido gerencial", d.resultado, "total", cmp && cmp.resultado) +
    "<div class='dre-linha secao'><span>Fora do resultado (não são despesa operacional)</span><span></span></div>" +
    linha("Retiradas do proprietário", -d.retiradas) +
    linha("Aportes pessoais", d.aportes) +
    linha("Compras de estoque (viram CMV na venda)", -d.comprasEstoque) +
    linha("Reserva de capital separada no mês (15%)", d.reservaMes) +
    "</div>" +
    '<p style="color:var(--muted);font-size:13px">Retiradas, aportes, transferências e reservas não entram no resultado operacional. Movimentações marcadas como pessoais também ficam fora da DRE.</p>';
}
function aplicarDRE() {
  MES_DRE = $("dre-mes").value || MES_DRE;
  MES_DRE_CMP = $("dre-mes-cmp").value || "";
  renderDRE();
}

// ------------------------- RELATÓRIOS -------------------------
function renderRelatorios() {
  const el = $("mod-relatorios");
  const fin = DB.financeiro || [];
  const porMes = {};
  fin.filter((f) => f.tipo === "receita" && !f.pessoal).forEach((f) => { const m = String(f.data).slice(0, 7); porMes[m] = (porMes[m] || 0) + (Number(f.valor_pago) || 0); });
  const fatHtml = Object.entries(porMes).sort().map(([m, v]) => "<div class='dre-linha'><span>" + m.slice(5, 7) + "/" + m.slice(0, 4) + "</span><strong>" + BRL(v) + "</strong></div>").join("") || vazio("Sem faturamento registrado ainda", "");
  const lucroProduto = {};
  (DB.venda_itens || []).forEach((i) => { lucroProduto[i.produto_id] = (lucroProduto[i.produto_id] || 0) + ((Number(i.preco_unitario) - Number(i.custo_unitario)) * Number(i.quantidade)); });
  const lucroProdHtml = Object.entries(lucroProduto).sort((a, b) => b[1] - a[1]).map(([id, v]) => "<div class='dre-linha'><span>" + esc(nomeProduto(id)) + "</span><strong>" + BRL(v) + "</strong></div>").join("") || vazio("Sem vendas ainda", "");
  const despCat = {};
  fin.filter((f) => f.tipo === "despesa" && !f.pessoal).forEach((f) => { despCat[f.categoria] = (despCat[f.categoria] || 0) + (Number(f.valor_pago) || 0); });
  const despHtml = Object.entries(despCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => "<div class='dre-linha'><span>" + esc(c) + "</span><strong>" + BRL(v) + "</strong></div>").join("") || vazio("Sem despesas ainda", "");
  const compForn = {};
  (DB.compras || []).forEach((c) => { compForn[c.fornecedor_id] = (compForn[c.fornecedor_id] || 0) + (Number(c.valor_total) || 0); });
  const compHtml = Object.entries(compForn).sort((a, b) => b[1] - a[1]).map(([id, v]) => "<div class='dre-linha'><span>" + esc(nomeFornecedor(id)) + "</span><strong>" + BRL(v) + "</strong></div>").join("") || vazio("Sem compras ainda", "");
  const fluxo = fin.slice(0, 100).map((f) => [fmtData(f.data), f.tipo, f.categoria, f.descricao || "", (Number(f.valor_pago) || 0).toFixed(2).replace(".", ",")]);
  el.innerHTML =
    '<div class="painel"><h3>Faturamento mensal</h3>' + fatHtml + '<div class="form-acoes"><button class="btn pequeno secundario" onclick="exportarCSV(\'faturamento\')">Exportar CSV</button></div></div>' +
    '<div class="painel"><h3>Lucro por produto</h3>' + lucroProdHtml + "</div>" +
    '<div class="painel"><h3>Despesas por categoria</h3>' + despHtml + "</div>" +
    '<div class="painel"><h3>Compras por fornecedor</h3>' + compHtml + "</div>" +
    '<div class="painel"><h3>Estoque atual</h3>' +
    ((DB.produtos || []).length ? '<div class="tabela-wrap"><table><tr><th>Produto</th><th>Qtd.</th><th>Custo</th><th>Preço</th></tr>' + (DB.produtos || []).map((p) => "<tr><td>" + esc(p.nome) + "</td><td>" + p.quantidade + "</td><td>" + BRL(p.custo_unitario) + "</td><td>" + BRL(p.preco_venda) + "</td></tr>").join("") + "</table></div>" : vazio("Estoque vazio", "")) +
    '<div class="form-acoes"><button class="btn pequeno secundario" onclick="exportarCSV(\'estoque\')">Exportar CSV</button></div></div>' +
    '<div class="painel"><h3>Fluxo de caixa</h3>' +
    (fluxo.length ? '<div class="tabela-wrap"><table><tr><th>Data</th><th>Tipo</th><th>Categoria</th><th>Descrição</th><th>Valor</th></tr>' + fluxo.map((r) => "<tr><td>" + r[0] + "</td><td>" + esc(r[1]) + "</td><td>" + esc(r[2]) + "</td><td class='wrap'>" + esc(r[3]) + "</td><td>" + r[4] + "</td></tr>").join("") + "</table></div>" : vazio("Sem movimentações", "")) +
    '<div class="form-acoes"><button class="btn pequeno secundario" onclick="exportarCSV(\'fluxo_caixa\')">Exportar CSV</button></div></div>' +
    '<div class="painel"><h3>Reservas acumuladas</h3>' +
    ((DB.reservas || []).map((r) => "<div class='dre-linha'><span>" + esc(r.tipo) + "</span><strong>" + BRL(r.saldo) + "</strong></div>").join("")) + "</div>";
}
function exportarCSV(nome) {
  let linhas = [];
  if (nome === "faturamento") {
    const porMes = {};
    (DB.financeiro || []).filter((f) => f.tipo === "receita" && !f.pessoal).forEach((f) => { const m = String(f.data).slice(0, 7); porMes[m] = (porMes[m] || 0) + (Number(f.valor_pago) || 0); });
    linhas = [["Mês", "Faturamento (R$)"]].concat(Object.entries(porMes).sort().map(([m, v]) => [m, v.toFixed(2).replace(".", ",")]));
  } else if (nome === "estoque") {
    linhas = [["Produto", "Categoria", "Quantidade", "Custo", "Preço"]].concat((DB.produtos || []).map((p) => [p.nome, p.categoria, p.quantidade, String(p.custo_unitario).replace(".", ","), String(p.preco_venda).replace(".", ",")]));
  } else if (nome === "fluxo_caixa") {
    linhas = [["Data", "Tipo", "Categoria", "Descrição", "Valor (R$)"]].concat((DB.financeiro || []).map((f) => [fmtData(f.data), f.tipo, f.categoria, f.descricao || "", (Number(f.valor_pago) || 0).toFixed(2).replace(".", ",")]));
  }
  baixarArquivo("ifacil-" + nome + ".csv", paraCSV(linhas), "text/csv;charset=utf-8");
  msg("Arquivo CSV baixado.");
}

// ------------------------- CONFIGURAÇÕES -------------------------
function renderConfiguracoes() {
  const el = $("mod-configuracoes");
  const taxas = DB.taxas_cartao || [];
  let h = '<div class="painel"><h3>Taxas de cartão por operadora e parcelamento</h3>' +
    '<details><summary>＋ Nova taxa</summary><form id="form-taxa"><div class="form-grid">' +
    '<div><label>Operadora</label><input name="operadora" required placeholder="Ex.: Stone, PagSeguro"></div>' +
    '<div><label>Modalidade</label><select name="modalidade"><option value="debito">Débito</option><option value="credito">Crédito</option></select></div>' +
    '<div><label>Parcelas</label><input name="parcelas" type="number" min="1" value="1"></div>' +
    '<div><label>Taxa (%)</label><input name="taxa_percentual" type="number" step="0.01" min="0" required></div>' +
    '</div><div class="form-acoes"><button class="btn" type="submit">Salvar taxa</button></div></form></details>' +
    (taxas.length ? '<div class="tabela-wrap"><table><tr><th>Operadora</th><th>Modalidade</th><th>Parcelas</th><th>Taxa</th><th></th></tr>' +
      taxas.map((t) => "<tr><td>" + esc(t.operadora) + "</td><td>" + esc(t.modalidade) + "</td><td>" + t.parcelas + "x</td><td>" + Number(t.taxa_percentual).toFixed(2).replace(".", ",") + "%</td><td><button class='btn pequeno perigo' onclick=\"excluirRegistro('taxas_cartao','" + t.id + "','configuracoes')\">Excluir</button></td></tr>").join("") + "</table></div>" : vazio("Nenhuma taxa cadastrada", "Cadastra as taxas das tuas maquininhas para consultar aqui.")) + "</div>" +
    '<div class="painel"><h3>Backup dos dados</h3><p style="font-size:14px;color:var(--muted)">Baixa uma cópia de todas as tabelas em JSON. Guarda esse arquivo num lugar seguro.</p><div class="form-acoes"><button class="btn secundario" onclick="fazerBackup()">Baixar backup (JSON)</button></div></div>' +
    '<div class="painel"><h3>Senha de acesso</h3><p style="font-size:14px;color:var(--muted)">A senha é a do teu login no Supabase (Authentication &gt; Users). Para trocar, usa a recuperação de senha do Supabase ou cria um novo usuário e apaga o antigo.</p></div>' +
    '<div class="painel"><h3>Registro de alterações</h3>' +
    ((DB.registro_alteracoes || []).length ? '<div class="tabela-wrap"><table><tr><th>Data</th><th>Tabela</th><th>Ação</th><th>Detalhe</th></tr>' +
      (DB.registro_alteracoes || []).slice(0, 50).map((r) => "<tr><td>" + fmtData(r.created_at) + "</td><td>" + esc(r.tabela) + "</td><td>" + esc(r.acao) + "</td><td class='wrap'>" + esc(r.detalhe || "") + "</td></tr>").join("") + "</table></div>" : vazio("Nenhuma alteração registrada ainda", "")) + "</div>" +
    '<div class="painel"><h3>Apagar todos os dados</h3><p style="font-size:14px;color:var(--muted)">Apaga clientes, OS, vendas, produtos, financeiro e reservas. Só usa se quiser recomeçar do zero.</p><div class="form-acoes"><button class="btn perigo" onclick="apagarTudo()">Apagar TODOS os dados</button></div></div>';
  el.innerHTML = h;
  const ft = $("form-taxa");
  if (ft) ft.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const { error } = await sb.from("taxas_cartao").insert({
      operadora: f.get("operadora").trim(), modalidade: f.get("modalidade"),
      parcelas: parseInt(f.get("parcelas")) || 1, taxa_percentual: num(f.get("taxa_percentual"))
    });
    if (error) { msg("Erro: " + error.message, "erro"); return; }
    msg("Taxa salva."); await recarregar("configuracoes");
  });
}
function fazerBackup() {
  baixarArquivo("ifacil-backup-" + hojeISO() + ".json", JSON.stringify(DB, null, 2), "application/json");
  msg("Backup baixado.");
}
async function apagarTudo() {
  if (!confirm("APAGAR TODOS OS DADOS do sistema? Isso não pode ser desfeito. Faz o backup antes se precisar.")) return;
  const senha = prompt("Digita APAGAR para confirmar:");
  if (senha !== "APAGAR") { msg("Cancelado.", "erro"); return; }
  const ordem = ["registro_alteracoes", "fidelidade_movimentacoes", "reserva_movimentacoes", "estoque_movimentacoes", "os_pecas", "venda_itens", "compra_itens", "ordens_servico", "vendas", "compras", "financeiro", "produtos", "clientes", "fornecedores", "taxas_cartao"];
  for (const t of ordem) { await sb.from(t).delete().neq("id", "00000000-0000-0000-0000-000000000000"); }
  await sb.from("fidelidade").delete().neq("cliente_id", "00000000-0000-0000-0000-000000000000");
  await sb.from("reservas").update({ saldo: 0 }).neq("tipo", "___nunca___");
  msg("Todos os dados foram apagados. O sistema está vazio de novo.");
  await recarregar("dashboard");
}

// ------------------------- início -------------------------
document.addEventListener("DOMContentLoaded", async () => {
  if (!initSupabase()) return; // config.js sem preencher: aviso na tela de login
  const { data } = await sb.auth.getSession();
  if (data.session) {
    mostrarApp(data.session.user.email);
    await carregarTudo();
    renderDashboard();
  }
  $("form-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("login-erro").textContent = "";
    try {
      await entrar($("login-email").value.trim(), $("login-senha").value);
      const s = await sb.auth.getSession();
      mostrarApp(s.data.session.user.email);
      await carregarTudo();
      renderDashboard();
    } catch (err) {
      $("login-erro").textContent = "Não consegui entrar. Confere o e-mail e a senha.";
    }
  });
  document.querySelectorAll(".nav-btn[data-modulo]").forEach((b) => b.addEventListener("click", () => irPara(b.dataset.modulo)));
  $("btn-sair").addEventListener("click", sair);
  $("btn-menu").addEventListener("click", () => $("sidebar").classList.toggle("aberta"));
});
