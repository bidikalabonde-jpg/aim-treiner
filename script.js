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
const btnIniciar = document.getElementById("btnIniciar");
const mensagemFinal = document.getElementById("mensagemFinal");
const playerNameInput = document.getElementById("playerName");
const listaPlacar = document.getElementById("listaPlacar");
const loadingPlacar = document.getElementById("loadingPlacar");

// ==========================================
// VARIÁVEIS DO JOGO
// ==========================================
let pontos = 0;
let cliques = 0;
let acertos = 0;
let tempoRestante = 30;
let intervaloTempo = null;
let intervaloAlvos = null;
let jogoAtivo = false;

// ==========================================
// FUNÇÕES SUPABASE
// ==========================================
async function enviarPontuacao(nome, score) {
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
            score: score
        })
    });

    if (!res.ok) {
        const txt = await res.text();
        throw new Error(`Erro ao salvar: ${res.status} - ${txt}`);
    }
}

async function carregarPlacarTop10() {
    loadingPlacar.style.display = "block";
    listaPlacar.innerHTML = "";

    try {
        const url = `${SUPABASE_URL}/rest/v1/scores?select=player_name,score,created_at&order=score.desc,created_at.asc&limit=10`;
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

        for (const item of dados) {
            const li = document.createElement("li");
            li.innerHTML = `
                <span class="placar-nome">${item.player_name}</span>
                <span class="placar-score">${item.score}</span>
            `;
            listaPlacar.appendChild(li);
        }
    } catch (e) {
        console.error(e);
        loadingPlacar.textContent = "Erro ao carregar placar";
    }
}

// ==========================================
// FUNÇÕES DO JOGO
// ==========================================
function iniciarJogo() {
    if (jogoAtivo) return;

    jogoAtivo = true;
    pontos = 0;
    cliques = 0;
    acertos = 0;
    tempoRestante = 30;
    pontosSpan.textContent = pontos;
    tempoSpan.textContent = tempoRestante;
    precisaoSpan.textContent = "0%";
    mensagemFinal.textContent = "";
    limparAlvos();
    mira.style.display = "block";

    intervaloTempo = setInterval(() => {
        tempoRestante--;
        tempoSpan.textContent = tempoRestante;

        if (tempoRestante <= 0) {
            encerrarJogo();
        }
    }, 1000);

    intervaloAlvos = setInterval(criarAlvo, 700);
}

async function encerrarJogo() {
    jogoAtivo = false;
    clearInterval(intervaloTempo);
    clearInterval(intervaloAlvos);
    limparAlvos();
    mira.style.display = "none";

    const precisaoFinal = cliques > 0 ? Math.round((acertos / cliques) * 100) : 0;
    mensagemFinal.textContent = `Fim! ${pontos} pontos · ${precisaoFinal}% precisão`;

    const nome = (playerNameInput.value || "").trim();

    if (nome !== "" && pontos > 0) {
        try {
            await enviarPontuacao(nome, pontos);
            await carregarPlacarTop10();
        } catch (e) {
            console.error(e);
            alert("Erro ao salvar pontuação. Verifique sua conexão e as configurações do Supabase.");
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
    alvos.forEach(a => a.remove());
}

function criarAlvo() {
    if (!jogoAtivo) return;

    const larguraArea = areaJogo.clientWidth;
    const alturaArea = areaJogo.clientHeight;
    const tamanhoAlvo = 50;

    const x = Math.random() * (larguraArea - tamanhoAlvo);
    const y = Math.random() * (alturaArea - tamanhoAlvo);

    const alvo = document.createElement("div");
    alvo.classList.add("alvo");
    alvo.style.left = `${x}px`;
    alvo.style.top = `${y}px`;

    alvo.addEventListener("click", function (event) {
        event.stopPropagation();
        if (!jogoAtivo) return;

        acertos++;
        pontos++;
        pontosSpan.textContent = pontos;
        atualizarPrecisao();
        alvo.remove();
    });

    areaJogo.appendChild(alvo);

    setTimeout(() => {
        if (areaJogo.contains(alvo)) {
            alvo.remove();
        }
    }, 1000);
}

function atualizarPrecisao() {
    if (cliques > 0) {
        const prec = Math.round((acertos / cliques) * 100);
        precisaoSpan.textContent = `${prec}%`;
    }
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

    mira.style.left = `${x - 15}px`;
    mira.style.top = `${y - 15}px`;
});

// ==========================================
// CARREGAR PLACAR AO ABRIR A PÁGINA
// ==========================================
carregarPlacarTop10();
