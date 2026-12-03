import * as vscode from 'vscode';

type LoggerFn = (chunk: string, stream?: 'stdout' | 'stderr') => void;

const DEFAULT_LOGIN_URL = 'http://localhost:4200/gw/auth/login';
const DEFAULT_JORNADA_URL =
  'http://localhost:3000/api/jornadas/abertura-contas';

const DEFAULT_USUARIO = 'm627529';
const DEFAULT_AGENCY = '3995';
const DEFAULT_ENVIRONMENT = 'TU';

const SECRET_KEY_PASSWORD = 'tdm-lab.biat.password';

export function activate(context: vscode.ExtensionContext) {
  const disposable = vscode.commands.registerCommand(
    'tdm-lab.helloWorld',
    () => {
      const panel = vscode.window.createWebviewPanel(
        'tdmLabApi',
        'TDM Lab — APIs',
        vscode.ViewColumn.One,
        {
          enableScripts: true
        }
      );

      panel.webview.html = getWebviewContent(panel.webview);

      panel.webview.onDidReceiveMessage(async (message) => {
        // Log message for debug
        panel.webview.postMessage({
          type: 'log',
          message: `Recebida mensagem: ${JSON.stringify(message)}`
        });

        if (message.command === 'executarDebitoAutomatico') {
          panel.webview.postMessage({
            type: 'log',
            message: 'Iniciando execução da jornada via HTTP (Node)...'
          });

          await executarJornadaAberturaContas(context, panel);

          panel.webview.postMessage({
            type: 'log',
            message: 'Execução da jornada finalizada.'
          });
          return;
        }
      });
    }
  );

  // NOVA PÁGINA: Executa DB
  const executaDbDisposable = vscode.commands.registerCommand(
    'tdm-lab.executaDb',
    () => {
      const panel = vscode.window.createWebviewPanel(
        'executaDbApi',
        'Executa DB — Contas Correntes PF',
        vscode.ViewColumn.One,
        {
          enableScripts: true
        }
      );

      panel.webview.html = getExecutaDbWebviewContent(panel.webview);

      panel.webview.onDidReceiveMessage(async (message) => {
        panel.webview.postMessage({
          type: 'log',
          message: `Recebida mensagem: ${JSON.stringify(message)}`
        });

        if (message.command === 'executarContasCorrentesPF') {
          panel.webview.postMessage({
            type: 'log',
            message: 'Iniciando execução da etapa "Contas Correntes PF"...'
          });

          await executarContasCorrentesPF(context, panel);

          panel.webview.postMessage({
            type: 'log',
            message: 'Execução da etapa finalizada.'
          });
        }
      });
    }
  );

  // Comando para apagar a senha salva (útil quando a senha foi digitada errada ou mudou)
  const limparSenhaDisposable = vscode.commands.registerCommand(
    'tdm-lab.limparSenha',
    async () => {
      await context.secrets.delete(SECRET_KEY_PASSWORD);
      vscode.window.showInformationMessage(
        'TDM Lab: senha salva removida. Ela será solicitada novamente na próxima execução.'
      );
    }
  );

  context.subscriptions.push(
    disposable,
    executaDbDisposable,
    limparSenhaDisposable
  );
}

async function executarJornadaAberturaContas(
  context: vscode.ExtensionContext,
  panel: vscode.WebviewPanel
): Promise<void> {
  const log: LoggerFn = (chunk, stream = 'stdout') => {
    panel.webview.postMessage({
      type: 'script-output',
      stream,
      chunk
    });
  };

  const title = 'Agendar Débito Automático';

  panel.webview.postMessage({
    type: 'script-start',
    title,
    scriptPath: DEFAULT_JORNADA_URL
  });

  const loginUrl =
    vscode.workspace.getConfiguration('tdmLab').get<string>('loginUrl') ??
    DEFAULT_LOGIN_URL;

  const jornadaUrl =
    vscode.workspace.getConfiguration('tdmLab').get<string>('jornadaUrl') ??
    DEFAULT_JORNADA_URL;

  const usuario =
    vscode.workspace.getConfiguration('tdmLab').get<string>('usuario') ??
    DEFAULT_USUARIO;

  const agency =
    vscode.workspace.getConfiguration('tdmLab').get<string>('agency') ??
    DEFAULT_AGENCY;

  const environment =
    vscode.workspace.getConfiguration('tdmLab').get<string>('environment') ??
    DEFAULT_ENVIRONMENT;

  let password = await context.secrets.get(SECRET_KEY_PASSWORD);

  if (!password) {
    password = await vscode.window.showInputBox({
      title: 'Senha do BIAT',
      prompt: `Informe a senha do usuário ${usuario} (será salva de forma segura no VS Code)`,
      password: true,
      ignoreFocusOut: true
    });

    if (password) {
      await context.secrets.store(SECRET_KEY_PASSWORD, password);
    }
  }

  if (!password) {
    panel.webview.postMessage({
      type: 'error',
      title,
      message: 'Senha não informada. Execução cancelada.'
    });
    panel.webview.postMessage({
      type: 'script-finished',
      title,
      success: false,
      exitCode: 1
    });
    return;
  }

  try {
    log(`[1/2] Obtendo token de acesso...\n`);

    const fetch = (await import('node-fetch')).default;

    const loginBody = JSON.stringify({
      username: usuario,
      password
    });

    const loginResponse = await fetch(loginUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: loginBody
    });

    const loginText = await loginResponse.text();

    if (!loginResponse.ok) {
      if (loginResponse.status === 401 || loginResponse.status === 403) {
        // Credenciais rejeitadas: remove a senha salva para que seja solicitada novamente
        await context.secrets.delete(SECRET_KEY_PASSWORD);
        throw new Error(
          `Falha no login (HTTP ${loginResponse.status}). Usuário "${usuario}" ou senha inválidos; a senha salva foi removida e será solicitada novamente na próxima execução. Body: ${loginText}`
        );
      }
      throw new Error(
        `Falha no login (HTTP ${loginResponse.status}). Body: ${loginText}`
      );
    }

    let loginJson: any;
    try {
      loginJson = JSON.parse(loginText);
    } catch (e) {
      throw new Error(`Resposta de login não é JSON válido: ${loginText}`);
    }

    let token: string | undefined =
      loginJson?.token ??
      loginJson?.access_token ??
      loginJson?.data?.token ??
      loginJson?.data?.access_token;

    if (typeof token === 'string') {
      token = token.replace(/^\s*Bearer\s+/i, '');
    }

    if (!token) {
      throw new Error('Token não retornado pela API de login.');
    }

    log(`[OK] Token obtido com sucesso.\n`);

    log(`\n[2/2] Iniciando jornada...\n\n`);

    const jornadaBody = JSON.stringify({
      environment,
      agency,
      username: usuario
    });

    const inicio = Date.now();

    const jornadaResponse = await fetch(jornadaUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: jornadaBody
    });

    const jornadaText = await jornadaResponse.text();

    if (!jornadaResponse.ok) {
      throw new Error(
        `Falha ao iniciar jornada (HTTP ${jornadaResponse.status}). Body: ${jornadaText}`
      );
    }

    let jornadaJson: any = null;
    try {
      jornadaJson = JSON.parse(jornadaText);
    } catch {
      // ok: pode ser que o endpoint retorne texto
    }

    const tempoTotal = Math.round(((Date.now() - inicio) / 1000) * 100) / 100;

    if (jornadaJson) {
      const conta = jornadaJson?.contaGerada?.conta ?? '(não informado)';
      const agencia = jornadaJson?.contaGerada?.agencia ?? '(não informado)';

      log(`==================================================\n`);
      log(`              EXECUCAO CONCLUIDA\n`);
      log(`==================================================\n\n`);
      log(`Conta Gerada : ${conta}\n`);
      log(`Agencia      : ${agencia}\n`);
      log(`Tempo Total  : ${tempoTotal} segundos\n\n`);

      if (Array.isArray(jornadaJson?.steps)) {
        log(`ETAPAS EXECUTADAS\n`);
        log(`--------------------------------------------------\n`);

        for (const step of jornadaJson.steps) {
          const stepName = step?.step ?? '(sem nome)';
          const status = step?.childStatus ?? 'Unknown';
          const ok = status === 'Completed';

          log(`\n${ok ? '[OK]' : '[ERRO]'} ${stepName}\n`);

          if (step?.effectiveJobId) {
            log(`Job ID.......: ${step.effectiveJobId}\n`);
          }
          if (step?.parentStatus) {
            log(`ParentStatus.: ${step.parentStatus}\n`);
          }
          if (step?.childStatus) {
            log(`ChildStatus..: ${step.childStatus}\n`);
          }
          if (typeof step?.sizeBytes === 'number') {
            log(`Size Bytes...: ${step.sizeBytes}\n`);
          }

          if (step?.extractedContaInfo) {
            log(`\nConta Encontrada\n`);
            if (step.extractedContaInfo?.agencia) {
              log(`Agencia......: ${step.extractedContaInfo.agencia}\n`);
            }
            if (step.extractedContaInfo?.conta) {
              log(`Conta........: ${step.extractedContaInfo.conta}\n`);
            }
            if (step.extractedContaInfo?.cpfCliente) {
              log(`CPF..........: ${step.extractedContaInfo.cpfCliente}\n`);
            }
          }
        }
      }

      // Persistir json em arquivo no workspace (se existir)
      const folders = vscode.workspace.workspaceFolders;
      if (folders?.length) {
        const wsFolder = folders[0].uri.fsPath;
        const fs = await import('fs/promises');
        const path = await import('path');
        const filePath = path.join(wsFolder, 'resultado-abertura-contas.json');
        await fs.writeFile(
          filePath,
          JSON.stringify(jornadaJson, null, 2),
          'utf8'
        );
        panel.webview.postMessage({
          type: 'log',
          message: `JSON salvo em: ${filePath}`
        });
      }
    } else {
      log(jornadaText + '\n');
    }

    panel.webview.postMessage({
      type: 'script-finished',
      title,
      success: true,
      exitCode: 0
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    panel.webview.postMessage({
      type: 'error',
      title,
      message: errorMessage
    });

    panel.webview.postMessage({
      type: 'script-finished',
      title,
      success: false,
      exitCode: 1
    });
  }
}

function getExecutaDbWebviewContent(webview: vscode.Webview): string {
  // Estrutura semelhante ao getWebviewContent, mas diferente título/card/handler
  const nonce = getNonce();
  return /* html */ `
    <!DOCTYPE html>
    <html lang="pt-BR">
    <head>
      <meta charset="UTF-8" />
      <meta
        http-equiv="Content-Security-Policy"
        content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';"
      />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <style>
        :root { color-scheme: dark; }
        body { color: var(--vscode-foreground); background: radial-gradient(circle at top right, rgba(45,140,255,0.14), transparent 22%), linear-gradient(180deg, var(--vscode-editor-background) 0%, var(--vscode-sideBar-background) 100%); font-family: var(--vscode-font-family); margin: 0; padding: 32px; }
        .container { max-width: 1080px; margin: 0 auto; }
        .header { margin-bottom: 28px; }
        h1 { font-size: 28px; margin: 0 0 8px; }
        .subtitle { color: var(--vscode-descriptionForeground); margin: 0; max-width: 720px; }
        .cards { display: grid; grid-template-columns: 1fr; gap: 16px; margin-bottom: 24px; }
        .card { background: linear-gradient(180deg, color-mix(in srgb, var(--vscode-editorWidget-background) 92%, white 8%) 0%, var(--vscode-editorWidget-background) 100%); border: 1px solid var(--vscode-widget-border); border-radius: 14px; padding: 20px; box-shadow: 0 12px 30px rgba(0,0,0,0.15); }
        .card.featured { border-color: color-mix(in srgb, var(--vscode-button-background) 55%, var(--vscode-widget-border) 45%); }
        .eyebrow { display: inline-flex; align-items: center; gap: 6px; background: rgba(59,130,246,0.12); color: #8cc8ff; border: 1px solid rgba(59,130,246,0.28); border-radius: 999px; font-size: 12px; font-weight: 700; letter-spacing: 0.04em; margin-bottom: 12px; padding: 5px 10px; text-transform: uppercase; }
        .card h2 { font-size: 18px; margin: 0 0 8px; }
        .card p { color: var(--vscode-descriptionForeground); line-height: 1.5; min-height: 48px; margin-bottom: 16px; }
        button { border: 0; border-radius: 8px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); cursor: pointer; font: inherit; font-weight: 700; padding: 11px 14px; width: 100%; transition: transform 0.12s ease, opacity 0.12s ease, background 0.12s ease; }
        button:hover { background: var(--vscode-button-hoverBackground); transform: translateY(-1px); }
        button:disabled { cursor: wait; opacity: 0.7; transform: none; }
        .status-panel { background: linear-gradient(180deg, color-mix(in srgb, var(--vscode-editorWidget-background) 94%, white 6%) 0%, var(--vscode-editorWidget-background) 100%); border: 1px solid var(--vscode-widget-border); border-radius: 14px; overflow: hidden; box-shadow: 0 12px 30px rgba(0,0,0,0.12); }
        .status-topbar { align-items: center; background: rgba(255,255,255,0.02); border-bottom: 1px solid var(--vscode-widget-border); display: flex; gap: 10px; justify-content: space-between; padding: 14px 18px; }
        .status-title-wrap { display: flex; align-items: center; gap: 10px; }
        .status-dot { width: 11px; height: 11px; border-radius: 50%; background: #6b7280; box-shadow: 0 0 0 4px rgba(107,114,128,0.12); }
        .status-dot.running { background: #f59e0b; box-shadow: 0 0 0 4px rgba(245,158,11,0.16); }
        .status-dot.success { background: #22c55e; box-shadow: 0 0 0 4px rgba(34,197,94,0.16); }
        .status-dot.error { background: #ef4444; box-shadow: 0 0 0 4px rgba(239,68,68,0.18); }
        .status-title { font-size: 15px; font-weight: 700; }
        .status-badge { border: 1px solid var(--vscode-widget-border); border-radius: 999px; color: var(--vscode-descriptionForeground); font-size: 12px; font-weight: 700; padding: 5px 10px; text-transform: uppercase; }
        .status-badge.running { color: #f7c35f; border-color: rgba(245,158,11,0.35); background: rgba(245,158,11,0.12); }
        .status-badge.success { color: #7ee2a8; border-color: rgba(34,197,94,0.35); background: rgba(34,197,94,0.12); }
        .status-badge.error { color: #ff9d9d; border-color: rgba(239,68,68,0.35); background: rgba(239,68,68,0.12); }
        .summary { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); padding: 16px 18px 8px; }
        .summary-card { background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 12px 14px; }
        .summary-label { color: var(--vscode-descriptionForeground); display: block; font-size: 12px; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.04em; }
        .summary-value { font-size: 14px; font-weight: 700; word-break: break-word; }
        .timeline { padding: 10px 18px 0; }
        .timeline-title { font-size: 13px; font-weight: 700; margin: 0 0 10px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--vscode-descriptionForeground); }
        .timeline-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; }
        .timeline-item { align-items: flex-start; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.055); border-radius: 10px; display: flex; gap: 10px; padding: 10px 12px; }
        .timeline-marker { width: 8px; min-width: 8px; border-radius: 999px; align-self: stretch; background: #4b5563; }
        .timeline-marker.stdout { background: #38bdf8; }
        .timeline-marker.stderr { background: #f87171; }
        .timeline-content { white-space: pre-wrap; word-break: break-word; line-height: 1.45; font-family: Consolas, 'Courier New', monospace; font-size: 12.5px; }
        .log-box { border-top: 1px solid var(--vscode-widget-border); padding: 0; }
        .log-header { display: flex; justify-content: space-between; gap: 12px; padding: 12px 18px; border-bottom: 1px solid rgba(255,255,255,0.06); }
        .log-title { font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--vscode-descriptionForeground); }
        .log-output { background: var(--vscode-textCodeBlock-background); color: var(--vscode-editor-foreground); margin: 0; min-height: 240px; max-height: 420px; overflow: auto; padding: 16px 18px; white-space: pre-wrap; font-family: Consolas, 'Courier New', monospace; line-height: 1.5; }
        .log-output .stderr { color: #ff9d9d; }
        .empty-state { color: var(--vscode-descriptionForeground); }
      </style>
    </head>
    <body>
      <main class="container">
        <header class="header">
          <h1>📊 Executa DB — Contas Correntes PF</h1>
          <p class="subtitle">
            Executa somente a etapa “Contas Correntes PF” (card cta-003/Agendar Débito Automático) vinda do projeto BIAT, simulando a execução individual deste card.
          </p>
        </header>
        <section class="cards">
          <article class="card featured">
            <div class="eyebrow">Etapa disponível</div>
            <h2>Contas Correntes PF</h2>
            <p>
              Executa o payload específico da etapa única “Contas Correntes PF” do card Agendar Débito Automático (ID: cta-003).
            </p>
            <button id="executarButton">Executar etapa</button>
          </article>
        </section>
        <section class="status-panel">
          <div class="status-topbar">
            <div class="status-title-wrap">
              <span class="status-dot" id="statusDot"></span>
              <div class="status-title" id="resultTitle">Pronto para execução</div>
            </div>
            <span class="status-badge" id="statusBadge">Aguardando</span>
          </div>
          <div class="summary">
            <div class="summary-card">
              <span class="summary-label">Card</span>
              <span class="summary-value" id="summaryJourney">Contas Correntes PF</span>
            </div>
            <div class="summary-card">
              <span class="summary-label">Execução</span>
              <span class="summary-value" id="summaryExecucao">Não iniciado</span>
            </div>
            <div class="summary-card">
              <span class="summary-label">Resultado</span>
              <span class="summary-value" id="summaryResult">Nenhuma execução</span>
            </div>
          </div>
          <div class="timeline">
            <div class="timeline-title">Etapas em destaque</div>
            <div class="timeline-list" id="timelineList">
              <div class="timeline-item">
                <span class="timeline-marker"></span>
                <div class="timeline-content empty-state">
                  Clique em "Executar etapa" para rodar “Contas Correntes PF” do card cta-003.
                </div>
              </div>
            </div>
          </div>
          <div class="log-box">
            <div class="log-header">
              <span class="log-title">Saída completa</span>
            </div>
            <pre class="log-output" id="result">Aguardando execução...</pre>
          </div>
        </section>
      </main>
      <script nonce="${nonce}">
        const vscode = acquireVsCodeApi();
        const result = document.getElementById('result');
        const statusBadge = document.getElementById('statusBadge');
        const statusDot = document.getElementById('statusDot');
        const timelineList = document.getElementById('timelineList');
        const summaryExecucao = document.getElementById('summaryExecucao');
        const summaryResult = document.getElementById('summaryResult');
        const executarButton = document.getElementById('executarButton');
        let collectedOutput = '';
        function setStatus(kind, title, badgeText) {
          document.getElementById('resultTitle').textContent = title;
          statusBadge.textContent = badgeText;
          statusBadge.className = 'status-badge' + (kind ? ' ' + kind : '');
          statusDot.className = 'status-dot' + (kind ? ' ' + kind : '');
        }
        function clearTimeline() { timelineList.innerHTML = ''; }
        function appendTimeline(text, stream) {
          const cleaned = String(text || '').trim();
          if (!cleaned) return;
          if (timelineList.children.length === 1 && timelineList.querySelector('.empty-state')) clearTimeline();
          const item = document.createElement('div');
          item.className = 'timeline-item';
          const marker = document.createElement('span');
          marker.className = 'timeline-marker' + (stream ? ' ' + stream : '');
          const content = document.createElement('div');
          content.className = 'timeline-content';
          content.textContent = cleaned;
          item.appendChild(marker);
          item.appendChild(content);
          timelineList.appendChild(item);
        }
        function appendLog(chunk, stream) {
          collectedOutput += chunk;
          if (stream === 'stderr') {
            const wrapper = document.createElement('span');
            wrapper.className = 'stderr';
            wrapper.textContent = chunk;
            result.appendChild(wrapper);
          } else {
            result.appendChild(document.createTextNode(chunk));
          }
          result.scrollTop = result.scrollHeight;
        }
        executarButton.addEventListener('click', () => {
          executarButton.disabled = true;
          collectedOutput = '';
          result.textContent = '';
          clearTimeline();
          appendTimeline('Preparando execução da etapa...', 'stdout');
          vscode.postMessage({ command: 'executarContasCorrentesPF' });
        });
        window.addEventListener('message', (event) => {
          const message = event.data;
          if (message.type === 'script-start') {
            setStatus('running', 'Executando etapa', 'Em andamento');
            summaryExecucao.textContent = message.scriptPath || 'Contas Correntes PF';
            summaryResult.textContent = 'Execução iniciada';
            result.textContent = '';
            appendTimeline('Execução iniciada.', 'stdout');
          }
          if (message.type === 'script-output') {
            appendLog(message.chunk || '', message.stream);
            const lines = String(message.chunk || '').split(/\\r?\\n/).map((line) => line.trim()).filter(Boolean);
            for (const line of lines) {
              appendTimeline(line, message.stream);
            }
          }
          if (message.type === 'script-finished') {
            executarButton.disabled = false;
            if (message.success) {
              setStatus('success', 'Etapa concluída', 'Concluído');
              summaryResult.textContent = 'Execução finalizada sem erros';
              appendTimeline('Processo finalizado com sucesso (exit code ' + message.exitCode + ').', 'stdout');
            } else {
              setStatus('error', 'Falha na etapa', 'Falha');
              summaryResult.textContent = 'Processo encerrado com falha (exit code ' + message.exitCode + ')';
              appendTimeline('Processo encerrado com erro (exit code ' + message.exitCode + ').', 'stderr');
            }
          }
          if (message.type === 'error') {
            executarButton.disabled = false;
            setStatus('error', message.title || 'Erro na execução', 'Falha');
            summaryResult.textContent = message.message;
            appendTimeline(message.message, 'stderr');
            if (!result.textContent.trim()) {
              result.textContent = message.message;
            } else {
              appendLog('\\n' + message.message, 'stderr');
            }
          }
          if (message.type === 'log') {
            appendTimeline('[DEBUG] ' + message.message, 'stdout');
          }
        });
      </script>
    </body>
    </html>
  `;
}

function getWebviewContent(webview: vscode.Webview): string {
  const nonce = getNonce();

  return /* html */ `
    <!DOCTYPE html>
    <html lang="pt-BR">
    <head>
      <meta charset="UTF-8" />
      <meta
        http-equiv="Content-Security-Policy"
        content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';"
      />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />

      <style>
        :root {
          color-scheme: dark;
        }

        body {
          color: var(--vscode-foreground);
          background:
            radial-gradient(circle at top right, rgba(45, 140, 255, 0.14), transparent 22%),
            linear-gradient(180deg, var(--vscode-editor-background) 0%, var(--vscode-sideBar-background) 100%);
          font-family: var(--vscode-font-family);
          margin: 0;
          padding: 32px;
        }

        .container {
          max-width: 1080px;
          margin: 0 auto;
        }

        .header {
          margin-bottom: 28px;
        }

        h1 {
          font-size: 28px;
          margin: 0 0 8px;
        }

        .subtitle {
          color: var(--vscode-descriptionForeground);
          margin: 0;
          max-width: 720px;
        }

        .cards {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
          gap: 16px;
          margin-bottom: 24px;
        }

        .card {
          background: linear-gradient(
            180deg,
            color-mix(in srgb, var(--vscode-editorWidget-background) 92%, white 8%) 0%,
            var(--vscode-editorWidget-background) 100%
          );
          border: 1px solid var(--vscode-widget-border);
          border-radius: 14px;
          padding: 20px;
          box-shadow: 0 12px 30px rgba(0, 0, 0, 0.15);
        }

        .card.featured {
          border-color: color-mix(in srgb, var(--vscode-button-background) 55%, var(--vscode-widget-border) 45%);
        }

        .eyebrow {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          background: rgba(59, 130, 246, 0.12);
          color: #8cc8ff;
          border: 1px solid rgba(59, 130, 246, 0.28);
          border-radius: 999px;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.04em;
          margin-bottom: 12px;
          padding: 5px 10px;
          text-transform: uppercase;
        }

        .card h2 {
          font-size: 18px;
          margin: 0 0 8px;
        }

        .card p {
          color: var(--vscode-descriptionForeground);
          line-height: 1.5;
          min-height: 48px;
          margin-bottom: 16px;
        }

        button {
          border: 0;
          border-radius: 8px;
          background: var(--vscode-button-background);
          color: var(--vscode-button-foreground);
          cursor: pointer;
          font: inherit;
          font-weight: 700;
          padding: 11px 14px;
          width: 100%;
          transition:
            transform 0.12s ease,
            opacity 0.12s ease,
            background 0.12s ease;
        }

        button:hover {
          background: var(--vscode-button-hoverBackground);
          transform: translateY(-1px);
        }

        button:disabled {
          cursor: wait;
          opacity: 0.7;
          transform: none;
        }

        .status-panel {
          background: linear-gradient(
            180deg,
            color-mix(in srgb, var(--vscode-editorWidget-background) 94%, white 6%) 0%,
            var(--vscode-editorWidget-background) 100%
          );
          border: 1px solid var(--vscode-widget-border);
          border-radius: 14px;
          overflow: hidden;
          box-shadow: 0 12px 30px rgba(0, 0, 0, 0.12);
        }

        .status-topbar {
          align-items: center;
          background: rgba(255, 255, 255, 0.02);
          border-bottom: 1px solid var(--vscode-widget-border);
          display: flex;
          gap: 10px;
          justify-content: space-between;
          padding: 14px 18px;
        }

        .status-title-wrap {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .status-dot {
          width: 11px;
          height: 11px;
          border-radius: 50%;
          background: #6b7280;
          box-shadow: 0 0 0 4px rgba(107, 114, 128, 0.12);
        }

        .status-dot.running {
          background: #f59e0b;
          box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.16);
        }

        .status-dot.success {
          background: #22c55e;
          box-shadow: 0 0 0 4px rgba(34, 197, 94, 0.16);
        }

        .status-dot.error {
          background: #ef4444;
          box-shadow: 0 0 0 4px rgba(239, 68, 68, 0.18);
        }

        .status-title {
          font-size: 15px;
          font-weight: 700;
        }

        .status-badge {
          border: 1px solid var(--vscode-widget-border);
          border-radius: 999px;
          color: var(--vscode-descriptionForeground);
          font-size: 12px;
          font-weight: 700;
          padding: 5px 10px;
          text-transform: uppercase;
        }

        .status-badge.running {
          color: #f7c35f;
          border-color: rgba(245, 158, 11, 0.35);
          background: rgba(245, 158, 11, 0.12);
        }

        .status-badge.success {
          color: #7ee2a8;
          border-color: rgba(34, 197, 94, 0.35);
          background: rgba(34, 197, 94, 0.12);
        }

        .status-badge.error {
          color: #ff9d9d;
          border-color: rgba(239, 68, 68, 0.35);
          background: rgba(239, 68, 68, 0.12);
        }

        .summary {
          display: grid;
          gap: 12px;
          grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
          padding: 16px 18px 8px;
        }

        .summary-card {
          background: rgba(255, 255, 255, 0.025);
          border: 1px solid rgba(255, 255, 255, 0.06);
          border-radius: 12px;
          padding: 12px 14px;
        }

        .summary-label {
          color: var(--vscode-descriptionForeground);
          display: block;
          font-size: 12px;
          margin-bottom: 6px;
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }

        .summary-value {
          font-size: 14px;
          font-weight: 700;
          word-break: break-word;
        }

        .timeline {
          padding: 10px 18px 0;
        }

        .timeline-title {
          font-size: 13px;
          font-weight: 700;
          margin: 0 0 10px;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--vscode-descriptionForeground);
        }

        .timeline-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
          margin-bottom: 16px;
        }

        .timeline-item {
          align-items: flex-start;
          background: rgba(255, 255, 255, 0.025);
          border: 1px solid rgba(255, 255, 255, 0.055);
          border-radius: 10px;
          display: flex;
          gap: 10px;
          padding: 10px 12px;
        }

        .timeline-marker {
          width: 8px;
          min-width: 8px;
          border-radius: 999px;
          align-self: stretch;
          background: #4b5563;
        }

        .timeline-marker.stdout {
          background: #38bdf8;
        }

        .timeline-marker.stderr {
          background: #f87171;
        }

        .timeline-content {
          white-space: pre-wrap;
          word-break: break-word;
          line-height: 1.45;
          font-family: Consolas, 'Courier New', monospace;
          font-size: 12.5px;
        }

        .log-box {
          border-top: 1px solid var(--vscode-widget-border);
          padding: 0;
        }

        .log-header {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          padding: 12px 18px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.06);
        }

        .log-title {
          font-size: 13px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--vscode-descriptionForeground);
        }

        .log-output {
          background: var(--vscode-textCodeBlock-background);
          color: var(--vscode-editor-foreground);
          margin: 0;
          min-height: 240px;
          max-height: 420px;
          overflow: auto;
          padding: 16px 18px;
          white-space: pre-wrap;
          font-family: Consolas, 'Courier New', monospace;
          line-height: 1.5;
        }

        .log-output .stderr {
          color: #ff9d9d;
        }

        .empty-state {
          color: var(--vscode-descriptionForeground);
        }
      </style>
    </head>

    <body>
      <main class="container">
        <header class="header">
          <h1>🚀 TDM Lab — Jornadas</h1>
          <p class="subtitle">
            Execute jornadas locais a partir do VS Code e acompanhe visualmente os passos
            retornados pelo script em uma interface mais agradável.
          </p>
        </header>

        <section class="cards">
          <article class="card featured">
            <div class="eyebrow">Jornada disponível</div>
            <h2>Agendar Débito Automático</h2>
            <p>
              Executa o script existente da jornada e exibe na tela os passos, logs
              e status final da operação.
            </p>
            <button id="debitoButton">Executar jornada</button>
          </article>
        </section>

        <section class="status-panel">
          <div class="status-topbar">
            <div class="status-title-wrap">
              <span class="status-dot" id="statusDot"></span>
              <div class="status-title" id="resultTitle">Pronto para execução</div>
            </div>
            <span class="status-badge" id="statusBadge">Aguardando</span>
          </div>

          <div class="summary">
            <div class="summary-card">
              <span class="summary-label">Jornada</span>
              <span class="summary-value" id="summaryJourney">Agendar Débito Automático</span>
            </div>
            <div class="summary-card">
              <span class="summary-label">Script</span>
              <span class="summary-value" id="summaryScript">Não iniciado</span>
            </div>
            <div class="summary-card">
              <span class="summary-label">Resultado</span>
              <span class="summary-value" id="summaryResult">Nenhuma execução</span>
            </div>
          </div>

          <div class="timeline">
            <div class="timeline-title">Etapas em destaque</div>
            <div class="timeline-list" id="timelineList">
              <div class="timeline-item">
                <span class="timeline-marker"></span>
                <div class="timeline-content empty-state">
                  Clique em "Executar jornada" para iniciar o script e acompanhar os passos.
                </div>
              </div>
            </div>
          </div>

          <div class="log-box">
            <div class="log-header">
              <span class="log-title">Saída completa do script</span>
            </div>
            <pre class="log-output" id="result">Aguardando execução...</pre>
          </div>
        </section>
      </main>

      <script nonce="${nonce}">
        const vscode = acquireVsCodeApi();

        const result = document.getElementById('result');
        const resultTitle = document.getElementById('resultTitle');
        const statusBadge = document.getElementById('statusBadge');
        const statusDot = document.getElementById('statusDot');
        const timelineList = document.getElementById('timelineList');
        const summaryScript = document.getElementById('summaryScript');
        const summaryResult = document.getElementById('summaryResult');
        const debitoButton = document.getElementById('debitoButton');

        appendTimeline('[DEBUG] Script da Webview carregado.', 'stdout');

        let collectedOutput = '';

        function setStatus(kind, title, badgeText) {
          resultTitle.textContent = title;
          statusBadge.textContent = badgeText;
          statusBadge.className = 'status-badge' + (kind ? ' ' + kind : '');
          statusDot.className = 'status-dot' + (kind ? ' ' + kind : '');
        }

        function clearTimeline() {
          timelineList.innerHTML = '';
        }

        function appendTimeline(text, stream) {
          const cleaned = String(text || '').trim();
          if (!cleaned) {
            return;
          }

          if (
            timelineList.children.length === 1 &&
            timelineList.querySelector('.empty-state')
          ) {
            clearTimeline();
          }

          const item = document.createElement('div');
          item.className = 'timeline-item';

          const marker = document.createElement('span');
          marker.className = 'timeline-marker' + (stream ? ' ' + stream : '');

          const content = document.createElement('div');
          content.className = 'timeline-content';
          content.textContent = cleaned;

          item.appendChild(marker);
          item.appendChild(content);
          timelineList.appendChild(item);
        }

        function appendLog(chunk, stream) {
          collectedOutput += chunk;

          if (stream === 'stderr') {
            const wrapper = document.createElement('span');
            wrapper.className = 'stderr';
            wrapper.textContent = chunk;
            result.appendChild(wrapper);
          } else {
            result.appendChild(document.createTextNode(chunk));
          }

          result.scrollTop = result.scrollHeight;
        }

        document.getElementById('debitoButton').addEventListener('click', () => {
          debitoButton.disabled = true;
          collectedOutput = '';
          result.textContent = '';
          clearTimeline();
          appendTimeline('Preparando execução da jornada...', 'stdout');
          vscode.postMessage({ command: 'executarDebitoAutomatico' });
        });

        window.addEventListener('message', (event) => {
          const message = event.data;

          if (message.type === 'script-start') {
            setStatus('running', 'Executando jornada', 'Em andamento');
            summaryScript.textContent = message.scriptPath;
            summaryResult.textContent = 'Execução iniciada';
            result.textContent = '';
            appendTimeline('Script iniciado com sucesso.', 'stdout');
          }

          if (message.type === 'script-output') {
            appendLog(message.chunk || '', message.stream);

            const lines = String(message.chunk || '')
              .split(/\\r?\\n/)
              .map((line) => line.trim())
              .filter(Boolean);

            for (const line of lines) {
              if (
                line.includes('[1/2]') ||
                line.includes('[2/2]') ||
                line.includes('[OK]') ||
                line.includes('[ERRO]') ||
                line.includes('EXECUCAO CONCLUIDA') ||
                line.includes('RESUMO FINAL') ||
                line.includes('Obtendo token') ||
                line.includes('Iniciando jornada') ||
                line.includes('Conta Gerada') ||
                line.includes('Tempo Total')
              ) {
                appendTimeline(line, message.stream);
              }
            }
          }

          if (message.type === 'script-finished') {
            debitoButton.disabled = false;

            if (message.success) {
              setStatus('success', 'Jornada concluída com sucesso', 'Concluído');
              summaryResult.textContent = 'Execução finalizada sem erros';
              appendTimeline(
                'Processo finalizado com sucesso (exit code ' + message.exitCode + ').',
                'stdout'
              );
            } else {
              setStatus('error', 'Jornada finalizada com erro', 'Falha');
              summaryResult.textContent =
                'Processo encerrado com falha (exit code ' + message.exitCode + ')';
              appendTimeline(
                'Processo encerrado com erro (exit code ' + message.exitCode + ').',
                'stderr'
              );
            }
          }

          if (message.type === 'loading') {
            setStatus('running', message.title || 'Processando', 'Em andamento');
            summaryResult.textContent = message.message;
            result.textContent = message.message;
          }

          if (message.type === 'result') {
            debitoButton.disabled = false;
            setStatus(
              message.success ? 'success' : 'error',
              (message.title || 'Resposta') + ' — HTTP ' + message.status,
              message.success ? 'Concluído' : 'Falha'
            );
            summaryResult.textContent =
              'Resposta HTTP ' + message.status;
            result.textContent = JSON.stringify(message.data, null, 2);
          }

          if (message.type === 'error') {
            debitoButton.disabled = false;
            setStatus('error', message.title || 'Erro na execução', 'Falha');
            summaryResult.textContent = message.message;
            appendTimeline(message.message, 'stderr');

            if (!result.textContent.trim()) {
              result.textContent = message.message;
            } else {
              appendLog('\\n' + message.message, 'stderr');
            }
          }

          if (message.type === 'log') {
            appendTimeline('[DEBUG] ' + message.message, 'stdout');
          }
        });
      </script>
    </body>
    </html>
  `;
}

async function executarContasCorrentesPF(
  context: vscode.ExtensionContext,
  panel: vscode.WebviewPanel
): Promise<void> {
  // Aqui você deve ajustar para disparar APENAS a etapa 'Contas Correntes PF'.
  // Os detalhes reais do payload de "Contas Correntes PF" (do card cta-003) devem ser obtidos do projeto externo/manual.
  // Exemplo genérico:
  const log: LoggerFn = (chunk, stream = 'stdout') => {
    panel.webview.postMessage({
      type: 'script-output',
      stream,
      chunk
    });
  };
  const title = 'Contas Correntes PF';
  panel.webview.postMessage({
    type: 'script-start',
    title,
    scriptPath: 'Contas Correntes PF'
  });
  try {
    log('[1/1] Executando etapa única: Contas Correntes PF...');
    // === TODO: Substitua abaixo pelo payload/código real da etapa, extraído do projeto externo. ===
    // Exemplo simulado (depois, personalize com o endpoint/corpo real):
    const fetch = (await import('node-fetch')).default;
    // Este URL e o body precisam ser ajustados para refletir a etapa "Contas Correntes PF" real:
    const url = 'http://localhost:3000/api/jornadas/contas-correntes-pf';
    const usuario = 'm627529';
    const agency = '3995';
    const environment = 'TU';
    const password = await context.secrets.get('tdm-lab.biat.password');
    if (!password) {
      throw new Error('Senha não informada. Execute a jornada principal primeiro para cadastrar a senha.');
    }
    // Simula login/token igual ao usado antes (em produção, adapte se endpoint mudar).
    const loginUrl = 'http://localhost:4200/gw/auth/login';
    const loginBody = JSON.stringify({ username: usuario, password });
    const loginResponse = await fetch(loginUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', Accept: 'application/json'
      },
      body: loginBody
    });
    const loginText = await loginResponse.text();
    if (!loginResponse.ok) {
      if (loginResponse.status === 401 || loginResponse.status === 403) {
        // Credenciais rejeitadas: remove a senha salva para que seja solicitada novamente
        await context.secrets.delete(SECRET_KEY_PASSWORD);
        throw new Error(
          `Falha no login (HTTP ${loginResponse.status}). Usuário "${usuario}" ou senha inválidos; a senha salva foi removida. Execute a jornada principal para cadastrar a senha novamente. Body: ${loginText}`
        );
      }
      throw new Error(
        `Falha no login (HTTP ${loginResponse.status}). Body: ${loginText}`
      );
    }
    let loginJson: any;
    try {
      loginJson = JSON.parse(loginText);
    } catch {
      throw new Error(`Resposta de login não é JSON válido: ${loginText}`);
    }
    let token = loginJson?.token ?? loginJson?.access_token ?? loginJson?.data?.token ?? loginJson?.data?.access_token;
    if (typeof token === 'string') {
      token = token.replace(/^\s*Bearer\s+/i, '');
    }
    if (!token) {
      throw new Error('Token não retornado pela API de login.');
    }
    log('[OK] Autenticado. Agora executando etapa Contas Correntes PF...');
    // ATENÇÃO: payload de exemplo. Substitua conforme seu Card cta-003/Contas Correntes PF:
    const etapaBody = JSON.stringify({
      environment,
      agency,
      username: usuario
      // ...outros campos necessários...
    });
    const etapaResponse = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: etapaBody
    });
    const etapaText = await etapaResponse.text();
    if (!etapaResponse.ok) {
      throw new Error(
        `Falha ao executar etapa Contas Correntes PF (HTTP ${etapaResponse.status}): ${etapaText}`
      );
    }
    log('[OK] Etapa executada com sucesso.\n');
    try {
      const etapaJson = JSON.parse(etapaText);
      log(JSON.stringify(etapaJson, null, 2));
    } catch {
      log(etapaText);
    }
    panel.webview.postMessage({
      type: 'script-finished',
      title,
      success: true,
      exitCode: 0
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    panel.webview.postMessage({
      type: 'error',
      title,
      message: errorMessage
    });
    panel.webview.postMessage({
      type: 'script-finished',
      title,
      success: false,
      exitCode: 1
    });
  }
}

function getNonce(): string {
  const characters =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

  let value = '';

  for (let index = 0; index < 32; index++) {
    value += characters.charAt(
      Math.floor(Math.random() * characters.length)
    );
  }

  return value;
}
