// ==========================================
// CONFIGURAÇÃO DO SUPABASE
// ==========================================
const SUPABASE_URL = "https://gumehgxsztqkmlfqirge.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_2z1SApedUfGLBrl2V9kCsw_lsDVKV6k";

// ==========================================
// ELEMENTOS DO DOM
// ==========================================
const areaJogo = document.getElementById("areaJogo");
const mira = document.getElementById("mira");
const pontosSpan = document.getElementById("pontos");
const tempoSpan = document.getElementById("tempo");
const precisaoSpan = document.getElementById("precisao");
const headshotsSpan = document.getElementById("headshots");
const btnIniciar = document.getElementById("btnIniciar");
const resultadoDiv = document.getElementById("resultado");
const playerNameInput = document.getElementById("playerName");
const listaPlacar = document.getElementById("listaPlacar");
const loadingPlacar = document.getElementById("loadingPlacar");
const modoSelect = document.getElementById("modoJogo");
const tamanhoSelect = document.getElementById("tamanhoAlvo");
const duracaoSelect = document.getElementById("duracao");
const filtroPlacarSelect = document.getElementById("filtroPlacar");

// ==========================================
// VARIÁVEIS DO JOGO
// ==========================================
let pontos = 0;
let cliques = 0;
let acertos = 0;
let headshots = 0;
let tempoRestante = 60;
let intervaloTempo = null;
let intervaloAlvos = null;
let jogoAtivo = false;

// p/ controlar posições e movimento
let ultimoAlvoX = null;
let ultimoAlvoY = null;

// loop de movimento (tracking / strafe)
let movementLoopId = null;
let lastFrameTime = null;

// Config por modo (bem diferentes agora)
const modoConfig = {
  static: {
    spawnInterval: 900,   // intervalo entre novos alvos
    lifetime: 1400,       // tempo de vida do alvo
    maxTargets: 4         // vários alvos na tela
  },
  flick: {
    spawnInterval: 0,     // não usa intervalo; respawna assim que morre
    lifetime: 500,        // alvo vive muito pouco
    maxTargets: 1
  },
  tracking: {
    spawnInterval: 0,     // 1 alvo vivo o tempo todo, se mexendo
    lifetime: 2500,
    maxTargets: 1
  },
  strafe: {
    spawnInterval: 800,   // novos inimigos strafando
    lifetime: 2200,
    maxTargets: 3
  }
};

function getTamanhoAlvoPx() {
  const t = tamanhoSelect.value;
  if (t === "grande") return 70;
  if (t === "medio") return 45;   // parecido com cabeça do Valorant
  return 30;                      // pequeno/avançado
}

// ==========================================
// FUNÇÕES SUPABASE
// ==========================================
async function enviarPontuacao({ nome, score, modo, duracao, headshots, accuracy }) {
  const url = `${SUPABASE_URL}/rest/v1/scores`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": SUPABASE_ANON_KEY,
      "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
      "Prefer": "return=minimal"
    },
    body: JSON.stringify({
      player_name: nome,
      score: score,
      mode: modo,
      duration_seconds: duracao,
      headshots: headshots,
      accuracy: accuracy
    })
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Erro ao salvar: ${res.status} - ${txt}`);
  }
}

function modoLabel(m) {
  switch (m) {
    case "static": return "Static";
    case "flick": return "Flick";
    case "tracking": return "Tracking";
    case "strafe": return "Strafe";
    default: return m || "Static";
  }
}

async function carregarPlacarTop10() {
  loadingPlacar.style.display = "block";
  listaPlacar.innerHTML = "";

  const filtroModo = filtroPlacarSelect.value;

  try {
    let url = `${SUPABASE_URL}/rest/v1/scores?select=player_name,score,mode,duration_seconds,headshots,accuracy,created_at&order=score.desc,created_at.asc&limit=10`;
    if (filtroModo !== "todos") {
      url += `&mode=eq.${encodeURIComponent(filtroModo)}`;
    }

    const res = await fetch(url, {
      headers: {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": `Bearer ${SUPABASE_ANON_KEY}`
      }
    });

    if (!res.ok) {
      throw new Error(`Erro: ${res.status}`);
    }

    const dados = await res.json();

    loadingPlacar.style.display = "none";

    if (dados.length === 0) {
      listaPlacar.innerHTML = "<li style='text-align:center; color:#6c757d;'>Nenhum registro ainda</li>";
      return;
    }

    dados.forEach((item) => {
      const li = document.createElement("li");
      const acc = item.accuracy != null ? `${Math.round(item.accuracy)}%` : "-";
      const hs = item.headshots != null ? item.headshots : "-";
      const dur = item.duration_seconds || 60;

      li.innerHTML = `
        <div class="placar-item">
          <span class="placar-nome">${item.player_name}</span>
          <span class="placar-modo">${modoLabel(item.mode)}</span>
          <span class="placar-score">${item.score} pts</span>
        </div>
        <div style="font-size:0.75rem; color:#555; margin-top:4px;">
          ${dur}s · HS: ${hs} · Acc: ${acc}
        </div>
      `;
      listaPlacar.appendChild(li);
    });
  } catch (e) {
    console.error(e);
    loadingPlacar.textContent = "Erro ao carregar placar";
  }
}

// ==========================================
// LOOP DE MOVIMENTO (tracking / strafe)
// ==========================================
function startMovementLoop() {
  if (movementLoopId == null) {
    lastFrameTime = null;
    movementLoopId = requestAnimationFrame(stepMovement);
  }
}

function stopMovementLoop() {
  if (movementLoopId != null) {
    cancelAnimationFrame(movementLoopId);
    movementLoopId = null;
  }
  lastFrameTime = null;
}

function stepMovement(timestamp) {
  if (!jogoAtivo) {
    stopMovementLoop();
    return;
  }

  if (lastFrameTime == null) {
    lastFrameTime = timestamp;
  }
  const dt = (timestamp - lastFrameTime) / 1000; // segundos
  lastFrameTime = timestamp;

  const movingTargets = areaJogo.querySelectorAll(".alvo.moving");
  const w = areaJogo.clientWidth;
  const h = areaJogo.clientHeight;

  movingTargets.forEach((alvo) => {
    let x = parseFloat(alvo.dataset.x);
    let y = parseFloat(alvo.dataset.y);
    let vx = parseFloat(alvo.dataset.vx);
    let vy = parseFloat(alvo.dataset.vy);
    const size = parseFloat(alvo.dataset.size);

    x += vx * dt;
    y += vy * dt;

    const maxX = w - size;
    const maxY = h - size;

    // bate nas bordas e volta
    if (x < 0) {
      x = 0;
      vx = Math.abs(vx);
    } else if (x > maxX) {
      x = maxX;
      vx = -Math.abs(vx);
    }

    if (y < 0) {
      y = 0;
      vy = Math.abs(vy);
    } else if (y > maxY) {
      y = maxY;
      vy = -Math.abs(vy);
    }

    alvo.dataset.x = x;
    alvo.dataset.y = y;
    alvo.dataset.vx = vx;
    alvo.dataset.vy = vy;

    alvo.style.left = `${x}px`;
    alvo.style.top = `${y}px`;
  });

  movementLoopId = requestAnimationFrame(stepMovement);
}

// ==========================================
// FUNÇÕES DO JOGO
// ==========================================
function resetJogo() {
  pontos = 0;
  cliques = 0;
  acertos = 0;
  headshots = 0;
  ultimoAlvoX = null;
  ultimoAlvoY = null;

  pontosSpan.textContent = pontos;
  precisaoSpan.textContent = "0%";
  headshotsSpan.textContent = headshots;
  resultadoDiv.innerHTML = "";
}

function calcularPrecisao() {
  if (cliques === 0) return 0;
  return Math.round((acertos / cliques) * 100);
}

function iniciarJogo() {
  if (jogoAtivo) return;

  jogoAtivo = true;
  resetJogo();

  const duracao = parseInt(duracaoSelect.value, 10);
  tempoRestante = duracao;
  tempoSpan.textContent = tempoRestante;

  limparAlvos();
  mira.style.display = "block";

  const modo = modoSelect.value;
  const conf = modoConfig[modo] || modoConfig.static;

  intervaloTempo = setInterval(() => {
    tempoRestante--;
    tempoSpan.textContent = tempoRestante;

    if (tempoRestante <= 0) {
      encerrarJogo();
    }
  }, 1000);

  // Static e Strafe usam intervalo de spawn
  if (modo === "static" || modo === "strafe") {
    criarAlvo();
    intervaloAlvos = setInterval(criarAlvo, conf.spawnInterval);
  } else {
    // Flick e Tracking gerenciam respawn dentro do próprio alvo
    criarAlvo();
  }
}

async function encerrarJogo() {
  if (!jogoAtivo) return;

  jogoAtivo = false;
  clearInterval(intervaloTempo);
  clearInterval(intervaloAlvos);
  stopMovementLoop();
  limparAlvos();
  mira.style.display = "none";

  const precisaoFinal = calcularPrecisao();
  const hsRate = acertos > 0 ? Math.round((headshots / acertos) * 100) : 0;
  const modo = modoSelect.value;
  const duracao = parseInt(duracaoSelect.value, 10);

  resultadoDiv.innerHTML = `
    <h3>Resumo do treino</h3>
    <p>Pontos: <strong>${pontos}</strong></p>
    <p>Acertos: <strong>${acertos}</strong> · Cliques: <strong>${cliques}</strong></p>
    <p>Precisão: <strong>${precisaoFinal}%</strong></p>
    <p>Headshots: <strong>${headshots}</strong> (${hsRate}% dos acertos)</p>
    <p>Modo: <strong>${modoLabel(modo)}</strong> · Duração: <strong>${duracao}s</strong></p>
  `;

  const nome = (playerNameInput.value || "").trim();

  if (nome !== "" && pontos > 0) {
    try {
      await enviarPontuacao({
        nome,
        score: pontos,
        modo,
        duracao,
        headshots,
        accuracy: precisaoFinal
      });
      await carregarPlacarTop10();
    } catch (e) {
      console.error(e);
      alert("Erro ao salvar pontuação. Veja o console (F12 → Console).");
    }
  } else {
    try {
      await carregarPlacarTop10();
    } catch (e) {
      console.error(e);
    }
  }
}

function limparAlvos() {
  const alvos = areaJogo.querySelectorAll(".alvo");
  alvos.forEach((a) => a.remove());
}

// criação de alvo super diferenciada por modo
function criarAlvo() {
  if (!jogoAtivo) return;

  const larguraArea = areaJogo.clientWidth;
  const alturaArea = areaJogo.clientHeight;
  const modo = modoSelect.value;
  const conf = modoConfig[modo] || modoConfig.static;
  const tamanhoAlvo = getTamanhoAlvoPx();

  // limita quantidade simultânea
  const existentes = areaJogo.querySelectorAll(".alvo").length;
  if (existentes >= (conf.maxTargets || 3)) return;

  let x, y;

  const margem = tamanhoAlvo + 10;
  const centroX = larguraArea / 2;
  const centroY = alturaArea / 2;

  if (modo === "static") {
    // alvos parados em qualquer lugar
    x = margem + Math.random() * (larguraArea - 2 * margem);
    y = margem + Math.random() * (alturaArea - 2 * margem);
  } else if (modo === "flick") {
    // sempre longe do centro → simula flick grande
    let distOk = false;
    const minDist = larguraArea * 0.25;

    while (!distOk) {
      x = margem + Math.random() * (larguraArea - 2 * margem);
      y = margem + Math.random() * (alturaArea - 2 * margem);
      const dx = x - centroX;
      const dy = y - centroY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      distOk = dist > minDist;
    }
  } else if (modo === "tracking") {
    // começa perto do centro e depois se mexe em todas direções
    x = centroX - tamanhoAlvo / 2;
    y = centroY - tamanhoAlvo / 2;
  } else if (modo === "strafe") {
    // linha de cabeça, posições horizontais diferentes
    const headLevel = alturaArea * 0.4;
    y = headLevel - tamanhoAlvo / 2;
    x = margem + Math.random() * (larguraArea - 2 * margem);

    if (ultimoAlvoX !== null) {
      let tentativas = 0;
      while (Math.abs(x - ultimoAlvoX) < larguraArea * 0.3 && tentativas < 10) {
        x = margem + Math.random() * (larguraArea - 2 * margem);
        tentativas++;
      }
    }
  } else {
    x = margem + Math.random() * (larguraArea - 2 * margem);
    y = margem + Math.random() * (alturaArea - 2 * margem);
  }

  ultimoAlvoX = x;
  ultimoAlvoY = y;

  const alvo = document.createElement("div");
  alvo.classList.add("alvo", "headshot-zone");
  alvo.style.width = `${tamanhoAlvo}px`;
  alvo.style.height = `${tamanhoAlvo}px`;
  alvo.style.left = `${x}px`;
  alvo.style.top = `${y}px`;

  // dados básicos
  alvo.dataset.size = tamanhoAlvo;
  alvo.dataset.x = x;
  alvo.dataset.y = y;

  // MOVIMENTO por modo
  if (modo === "tracking") {
    // movimento diagonal, velocidade moderada
    const speed = 120 + Math.random() * 80; // px/s
    const angle = Math.random() * Math.PI * 2;
    alvo.dataset.vx = Math.cos(angle) * speed;
    alvo.dataset.vy = Math.sin(angle) * speed;
    alvo.classList.add("moving");
    startMovementLoop();
  } else if (modo === "strafe") {
    // movimento só horizontal, como inimigo strafando
    const speed = 140 + Math.random() * 60;
    const dir = Math.random() < 0.5 ? -1 : 1;
    alvo.dataset.vx = dir * speed;
    alvo.dataset.vy = 0;
    alvo.classList.add("moving");
    startMovementLoop();
  } else {
    alvo.dataset.vx = 0;
    alvo.dataset.vy = 0;
  }

  alvo.addEventListener("click", function (event) {
    event.stopPropagation();
    if (!jogoAtivo) return;

    cliques++;
    acertos++;

    // headshot = clique no centro
    const rect = alvo.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = event.clientX - cx;
    const dy = event.clientY - cy;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const raio = tamanhoAlvo / 2;

    if (dist <= raio * 0.35) {
      headshots++;
      pontos += 15;
    } else {
      pontos += 10;
    }

    pontosSpan.textContent = pontos;
    headshotsSpan.textContent = headshots;
    atualizarPrecisao();

    alvo.remove();

    // em FLICK e TRACKING já respawna outro logo depois
    const modoAtual = modoSelect.value;
    if (jogoAtivo && (modoAtual === "flick" || modoAtual === "tracking")) {
      setTimeout(criarAlvo, 120);
    }
  });

  areaJogo.appendChild(alvo);

  // vida do alvo (static / flick / strafe)
  if (conf.lifetime > 0) {
    setTimeout(() => {
      if (areaJogo.contains(alvo)) {
        alvo.remove();
        // em FLICK e TRACKING, se o jogador não atirar a tempo, outro alvo entra
        const modoAtual = modoSelect.value;
        if (jogoAtivo && (modoAtual === "flick" || modoAtual === "tracking")) {
          criarAlvo();
        }
      }
    }, conf.lifetime);
  }
}

function atualizarPrecisao() {
  const prec = calcularPrecisao();
  precisaoSpan.textContent = `${prec}%`;
}

// ==========================================
// EVENTOS
// ==========================================
btnIniciar.addEventListener("click", iniciarJogo);

areaJogo.addEventListener("click", function (e) {
  if (!jogoAtivo) return;
  if (e.target === areaJogo) {
    cliques++;
    atualizarPrecisao();
  }
});

areaJogo.addEventListener("mousemove", function (e) {
  if (!jogoAtivo) return;
  const rect = areaJogo.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;

  mira.style.left = `${x - 10}px`;
  mira.style.top = `${y - 10}px`;
});

filtroPlacarSelect.addEventListener("change", () => {
  carregarPlacarTop10().catch(console.error);
});

// ==========================================
// CARREGAR PLACAR AO ABRIR A PÁGINA
// ==========================================
carregarPlacarTop10().catch(console.error);
