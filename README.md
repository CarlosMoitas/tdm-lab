# TDM Lab (`tdm-lab`)

Extensão do Visual Studio Code para **teste de serviços** (TDM). Ela abre painéis (webviews) dentro do VS Code que disparam jornadas via HTTP contra serviços locais do BIAT e mostram, em tempo real, os passos, os logs e o resultado final.

- **Nome / ID:** `tdm-lab`
- **Versão:** `0.0.1`
- **Categoria:** Other
- **Linguagem:** TypeScript (bundle CommonJS gerado com esbuild)
- **Ponto de entrada:** `src/extension.ts` → `dist/extension.js`

---

## Sumário

1. [Funcionalidades](#1-funcionalidades)
2. [Pré-requisitos](#2-pré-requisitos)
3. [Instalação](#3-instalação)
4. [Executando em modo desenvolvimento](#4-executando-em-modo-desenvolvimento-janela-separada)
5. [Como usar](#5-como-usar)
6. [Configurações](#6-configurações)
7. [Estrutura do projeto](#7-estrutura-do-projeto)
8. [Arquitetura e componentes](#8-arquitetura-e-componentes)
9. [Scripts npm](#9-scripts-npm)
10. [Build, lint, testes e empacotamento](#10-build-lint-testes-e-empacotamento)
11. [Dependências](#11-dependências)
12. [Pontos de atenção e problemas conhecidos](#12-pontos-de-atenção-e-problemas-conhecidos)
13. [Solução de problemas](#13-solução-de-problemas)

---

## 1. Funcionalidades

A extensão contribui com três comandos, acessíveis pela Command Palette (`Ctrl+Shift+P`):

| Comando (título)                   | ID do comando         | Descrição                                                                                      |
| ---------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------- |
| **TDM: Abrir painel de APIs**      | `tdm-lab.helloWorld`  | Abre o painel "TDM Lab — APIs" e executa a jornada **Agendar Débito Automático** (abertura de contas). |
| **TDM: Abrir página Executa DB**   | `tdm-lab.executaDb`   | Abre o painel "Executa DB — Contas Correntes PF" e executa somente a etapa **Contas Correntes PF** (card `cta-003`). |
| **TDM: Limpar senha salva**        | `tdm-lab.limparSenha` | Remove do `SecretStorage` a senha do BIAT salva. Ela será solicitada novamente na próxima execução da jornada. |

Cada painel mostra:

- Botão de execução;
- Status (Aguardando / Em andamento / Concluído / Falha);
- Resumo (jornada, script/execução, resultado);
- Linha do tempo com as etapas em destaque;
- Saída completa (log) com `stderr` destacado em vermelho.

---

## 2. Pré-requisitos

| Item | Requisito |
| ---- | --------- |
| Visual Studio Code | Versão compatível com `engines.vscode` (`^1.140.0`) |
| Node.js | Versão compatível com `@types/node` 24.x (recomendado Node 20 LTS ou superior) |
| npm | Instalado junto com o Node.js |
| Git | Opcional, para versionamento |
| Serviços backend (execução real) | API de login em `http://localhost:4200/gw/auth/login` e API de jornadas em `http://localhost:3000/api/jornadas/...` |
| Credenciais | Usuário e senha do BIAT (a senha é solicitada na primeira execução) |

Extensões recomendadas do VS Code (definidas em `.vscode/extensions.json`):

- `dbaeumer.vscode-eslint` – lint no editor;
- `connor4312.esbuild-problem-matchers` – problem matcher usado pela task `watch:esbuild`;
- `ms-vscode.extension-test-runner` – execução dos testes pelo Test Explorer.

---

## 3. Instalação

### 3.1 Clonar e instalar dependências

```bash
git clone <url-do-repositorio> tdm-lab
cd tdm-lab
npm install
```

### 3.2 Compilar

```bash
npm run compile
```

Isso executa verificação de tipos (`tsc --noEmit`), lint (`eslint src`) e o bundle com esbuild, gerando `dist/extension.js`.

### 3.3 Instalar como extensão (arquivo `.vsix`)

Para usar a extensão fora do modo de desenvolvimento:

```bash
npm run package
npx @vscode/vsce package
code --install-extension tdm-lab-0.0.1.vsix
```

> O `@vscode/vsce` não está listado nas dependências do projeto; o `npx` baixa a ferramenta quando necessário.

Depois de instalar, reinicie o VS Code (ou execute **Developer: Reload Window**).

---

## 4. Executando em modo desenvolvimento (janela separada)

O projeto já traz a configuração **Run Extension** em `.vscode/launch.json`, que abre uma nova janela do VS Code chamada **[Extension Development Host]** com a extensão carregada.

1. Abra a pasta do projeto no VS Code.
2. Pressione **F5** (ou vá em *Run and Debug* → **Run Extension** → ▶).
3. O VS Code executa a task padrão de build (`watch`), que roda `watch:tsc` e `watch:esbuild` em segundo plano.
4. Uma nova janela abre com a extensão ativa.
5. Na nova janela, pressione `Ctrl+Shift+P` e execute um dos comandos **TDM**.

Para recarregar após alterar o código: na janela de desenvolvimento use `Ctrl+R` (**Developer: Reload Window**) ou o botão de reiniciar da barra de depuração.

Alternativa pelo terminal:

```bash
npm run compile
code --extensionDevelopmentPath="c:\Users\candremo\Documents\tdm-lab" --new-window
```

---

## 5. Como usar

### 5.1 Painel de APIs — jornada "Agendar Débito Automático"

1. Execute **TDM: Abrir painel de APIs**.
2. Clique em **Executar jornada**.
3. Na primeira execução, o VS Code pede a **senha do BIAT** (campo mascarado). Ela é guardada no `SecretStorage` do VS Code e reutilizada nas próximas execuções.
4. A extensão realiza:
   - **[1/2]** `POST` no `loginUrl` com `{ username, password }` para obter o token;
   - **[2/2]** `POST` no `jornadaUrl` com `{ environment, agency, username }` e header `Authorization: Bearer <token>`.
5. O painel exibe conta e agência geradas, tempo total e a lista de etapas (`[OK]` / `[ERRO]`, Job ID, ParentStatus, ChildStatus, Size Bytes e dados de conta extraídos).
6. Se houver uma pasta de workspace aberta, o JSON completo da resposta é salvo em `resultado-abertura-contas.json` na raiz da primeira pasta do workspace.

### 5.2 Painel Executa DB — etapa "Contas Correntes PF"

1. Execute **TDM: Abrir página Executa DB**.
2. Clique em **Executar etapa**.
3. A extensão autentica no BIAT usando a **senha já salva** e dispara a etapa única. Se a senha ainda não foi cadastrada, o painel mostra o erro: *"Senha não informada. Execute a jornada principal primeiro para cadastrar a senha."*

---

## 6. Configurações

O código lê as seguintes chaves em `vscode.workspace.getConfiguration('tdmLab')` (via `settings.json` de usuário ou de workspace):

| Chave                | Valor padrão                                         | Uso                                  |
| -------------------- | ---------------------------------------------------- | ------------------------------------ |
| `tdmLab.loginUrl`    | `http://localhost:4200/gw/auth/login`                | URL de login (obtenção do token)     |
| `tdmLab.jornadaUrl`  | `http://localhost:3000/api/jornadas/abertura-contas` | URL da jornada de abertura de contas |
| `tdmLab.usuario`     | `m627529`                                            | Usuário do BIAT                      |
| `tdmLab.agency`      | `3995`                                               | Agência                              |
| `tdmLab.environment` | `TU`                                                 | Ambiente                             |

Exemplo em `.vscode/settings.json` do workspace:

```json
{
  "tdmLab.loginUrl": "http://localhost:4200/gw/auth/login",
  "tdmLab.jornadaUrl": "http://localhost:3000/api/jornadas/abertura-contas",
  "tdmLab.usuario": "seu_usuario",
  "tdmLab.agency": "3995",
  "tdmLab.environment": "TU"
}
```

> **Importante:** essas chaves estão declaradas em `contributes.configuration` no `package.json`, então aparecem na interface de Settings (procure por "TDM Lab"). **Apenas a jornada "Agendar Débito Automático" usa essas configurações**; a etapa "Contas Correntes PF" usa valores fixos (ver [seção 12](#12-pontos-de-atenção-e-problemas-conhecidos)).

### Senha (SecretStorage)

- Chave interna: `tdm-lab.biat.password`.
- Armazenada de forma segura pelo VS Code (`context.secrets`), nunca em `settings.json`.
- Para apagar a senha salva, execute **TDM: Limpar senha salva**.
- Se o login retornar HTTP 401 ou 403 (usuário ou senha inválidos), a senha salva é removida automaticamente e será solicitada de novo na próxima execução. Isso vale para as duas telas.
- Confira também se `tdmLab.usuario` é o usuário correto; o padrão (`m627529`) pode não ser o seu.

---

## 7. Estrutura do projeto

```
tdm-lab/
├── .vscode/
│   ├── extensions.json      # Extensões recomendadas
│   ├── launch.json          # Configuração "Run Extension" (F5)
│   ├── settings.json        # Ajustes do workspace (exclusões de busca, tsc autoDetect off)
│   └── tasks.json           # Tasks de build/watch usadas pelo F5
├── src/
│   ├── extension.ts         # Código principal da extensão
│   └── test/
│       └── extension.test.ts# Teste de exemplo (Mocha)
├── dist/                    # Saída do esbuild (gerada; main = ./dist/extension.js)
├── out/                     # Saída do tsc para testes (gerada)
├── esbuild.js               # Script de bundle
├── eslint.config.mjs        # Regras de lint
├── tsconfig.json            # Configuração do TypeScript
├── .vscode-test.mjs         # Configuração do @vscode/test-cli
├── .vscodeignore            # Arquivos excluídos do pacote .vsix
├── .gitignore               # Arquivos ignorados pelo Git
├── .graphifyignore          # Arquivos ignorados pelo Graphify (grafo de conhecimento)
├── package.json             # Manifesto da extensão, scripts e dependências
├── package-lock.json        # Versões travadas das dependências
├── CHANGELOG.md             # Histórico de mudanças
├── vsc-extension-quickstart.md # Guia padrão do template de extensão
└── README.md                # Esta documentação
```

### Arquivos de configuração

| Arquivo | Função |
| ------- | ------ |
| `package.json` | Define nome, versão, `engines.vscode`, `main`, eventos de ativação (`onCommand:tdm-lab.helloWorld` e `onCommand:tdm-lab.executaDb`), comandos contribuídos, configurações (`contributes.configuration`), scripts e dependências. |
| `tsconfig.json` | `module: Node16`, `target: ES2022`, `strict: true`, `rootDir: src`, tipos `node` e `mocha`, `sourceMap: true`. |
| `esbuild.js` | Gera o bundle `dist/extension.js` a partir de `src/extension.ts` (formato `cjs`, plataforma `node`, `vscode` como `external`). Aceita `--watch` e `--production` (minifica e remove sourcemap). Inclui um plugin que imprime `[watch] build started/finished` e os erros, usado pelo problem matcher `$esbuild-watch`. |
| `eslint.config.mjs` | Regras (como *warning*): `curly`, `eqeqeq`, `no-throw-literal`, `semi` e `@typescript-eslint/naming-convention` para imports. |
| `.vscode-test.mjs` | Configuração do `@vscode/test-cli`: executa os testes compilados em `out/test/**/*.test.js`. |
| `.vscodeignore` | Define o que **não** entra no `.vsix` (código-fonte, configs, `node_modules`, mapas, etc.). |
| `.vscode/launch.json` | Configuração **Run Extension** (`extensionHost`), com `preLaunchTask` = task de build padrão. |
| `.vscode/tasks.json` | Tasks `watch` (padrão de build), `npm: watch:tsc`, `npm: watch:esbuild`, `watch-tests` e `tasks: watch-tests`. |

---

## 8. Arquitetura e componentes

Todo o código da extensão está em `src/extension.ts`.

### 8.1 Visão geral do fluxo

```
Command Palette
      │
      ▼
 activate() ──► registra comandos
      │
      ├─ tdm-lab.helloWorld ─► cria WebviewPanel "TDM Lab — APIs"
      │                          └─ botão ─► postMessage { command: "executarDebitoAutomatico" }
      │                                        └─ executarJornadaAberturaContas()
      │
      └─ tdm-lab.executaDb ──► cria WebviewPanel "Executa DB — Contas Correntes PF"
                                 └─ botão ─► postMessage { command: "executarContasCorrentesPF" }
                                               └─ executarContasCorrentesPF()

Extensão ──► (node-fetch) ──► API de login (token) ──► API de jornada/etapa
Extensão ──► webview: postMessage { type: "script-start" | "script-output" | "script-finished" | "error" | "log" }
```

### 8.2 Funções e constantes

| Elemento | Responsabilidade |
| -------- | ---------------- |
| `activate(context)` | Registra os comandos `tdm-lab.helloWorld`, `tdm-lab.executaDb` e `tdm-lab.limparSenha`, cria os painéis e trata as mensagens vindas da webview. Os comandos são adicionados em `context.subscriptions`. |
| `executarJornadaAberturaContas(context, panel)` | Lê as configurações `tdmLab.*`, obtém/solicita a senha, faz login, chama a jornada de abertura de contas, formata o resultado (conta, agência, tempo, etapas) e grava `resultado-abertura-contas.json` no workspace. |
| `executarContasCorrentesPF(context, panel)` | Executa a etapa única "Contas Correntes PF": reaproveita a senha salva, faz login e chama `http://localhost:3000/api/jornadas/contas-correntes-pf`. Contém um `TODO` indicando que o payload ainda é um exemplo. |
| `getWebviewContent(webview)` | Gera o HTML/CSS/JS do painel de APIs. |
| `getExecutaDbWebviewContent(webview)` | Gera o HTML/CSS/JS do painel Executa DB (mesma estrutura, com outro card e outro handler). |
| `getNonce()` | Gera um nonce de 32 caracteres usado na Content-Security-Policy dos scripts das webviews. |
| `LoggerFn` | Tipo da função de log que envia `script-output` à webview (`stdout` ou `stderr`). |
| `DEFAULT_*` | Valores padrão de URLs, usuário, agência e ambiente. |
| `SECRET_KEY_PASSWORD` | Chave do `SecretStorage` (`tdm-lab.biat.password`). |

### 8.3 Protocolo de mensagens

**Webview → extensão**

| Mensagem | Efeito |
| -------- | ------ |
| `{ command: "executarDebitoAutomatico" }` | Executa a jornada de abertura de contas. |
| `{ command: "executarContasCorrentesPF" }` | Executa a etapa Contas Correntes PF. |

**Extensão → webview**

| `type` | Campos | Uso na interface |
| ------ | ------ | ---------------- |
| `script-start` | `title`, `scriptPath` | Status "Em andamento" e resumo. |
| `script-output` | `stream`, `chunk` | Acrescenta ao log e à linha do tempo. |
| `script-finished` | `success`, `exitCode`, `title` | Status "Concluído" ou "Falha"; reabilita o botão. |
| `error` | `title`, `message` | Status "Falha" e mensagem de erro. |
| `log` | `message` | Linha de depuração (`[DEBUG]`) na linha do tempo. |

A webview do painel de APIs também trata `loading` e `result`, mas a extensão atual não envia essas mensagens.

### 8.4 Segurança

- As webviews usam `Content-Security-Policy` com `default-src 'none'` e scripts liberados somente via **nonce**.
- A senha fica no `SecretStorage` e não é gravada em arquivos nem exibida nos logs.
- O token é enviado no header `Authorization: Bearer ...` e não é registrado no log.

---

## 9. Scripts npm

| Script | Comando | Descrição |
| ------ | ------- | --------- |
| `compile` | `npm run check-types && npm run lint && node esbuild.js` | Verifica tipos, roda o lint e gera o bundle (desenvolvimento, com sourcemap). |
| `watch` | `npm-run-all -p watch:*` | Roda `watch:esbuild` e `watch:tsc` em paralelo. |
| `watch:esbuild` | `node esbuild.js --watch` | Rebuild automático do bundle. |
| `watch:tsc` | `tsc --noEmit --watch --project tsconfig.json` | Verificação de tipos contínua. |
| `package` | `npm run check-types && npm run lint && node esbuild.js --production` | Bundle de produção (minificado, sem sourcemap). |
| `vscode:prepublish` | `npm run package` | Executado automaticamente antes de publicar/empacotar com `vsce`. |
| `compile-tests` | `tsc -p . --outDir out` | Compila os testes para `out/`. |
| `watch-tests` | `tsc -p . -w --outDir out` | Compila os testes em modo watch. |
| `pretest` | `npm run compile-tests && npm run compile && npm run lint` | Preparação executada antes do `npm test`. |
| `check-types` | `tsc --noEmit` | Apenas verificação de tipos. |
| `lint` | `eslint src` | Lint do código-fonte. |
| `test` | `vscode-test` | Executa os testes em uma instância do VS Code. |

---

## 10. Build, lint, testes e empacotamento

### Build

```bash
npm run compile        # desenvolvimento
npm run package        # produção
```

O resultado é sempre `dist/extension.js` (campo `main` do `package.json`).

### Lint e tipos

```bash
npm run check-types
npm run lint
```

### Testes

```bash
npm test
```

- O `pretest` compila os testes para `out/` e roda compile + lint.
- O `@vscode/test-cli` baixa uma instância do VS Code na primeira execução (requer acesso à internet) e executa `out/test/**/*.test.js`.
- Atualmente existe apenas um teste de exemplo em `src/test/extension.test.ts`; não há testes cobrindo a lógica da extensão.

### Empacotamento

```bash
npm run package
npx @vscode/vsce package
```

Gera `tdm-lab-0.0.1.vsix`. O conteúdo do pacote é controlado por `.vscodeignore`.

---

## 11. Dependências

### Execução (`dependencies`)

| Pacote | Versão | Uso |
| ------ | ------ | --- |
| `node-fetch` | `^2.7.0` | Chamadas HTTP (login e jornadas). Importado dinamicamente com `await import('node-fetch')`. |
| `@types/node-fetch` | `^2.6.13` | Tipos do `node-fetch`. |

### Desenvolvimento (`devDependencies`)

| Pacote | Versão | Uso |
| ------ | ------ | --- |
| `typescript` | `^6.0.3` | Compilador e verificação de tipos. |
| `esbuild` | `^0.28.1` | Bundle da extensão. |
| `eslint` | `^10.5.0` | Lint. |
| `typescript-eslint` | `^8.61.1` | Parser e plugin do ESLint para TypeScript. |
| `npm-run-all` | `^4.1.5` | Execução paralela de scripts (`watch`). |
| `@types/vscode` | `^1.140.0` | Tipos da API do VS Code. |
| `@types/node` | `24.x` | Tipos do Node.js. |
| `@types/mocha` | `^10.0.10` | Tipos do Mocha (testes). |
| `@vscode/test-cli` | `^0.0.15` | CLI para rodar testes da extensão (`vscode-test`). |
| `@vscode/test-electron` | `^3.0.0` | Download e execução de uma instância do VS Code para os testes. |

Também há `overrides` no `package.json` para fixar versões seguras de `diff` (`^8.0.4`) e `serialize-javascript` (`^7.0.6`).

---

## 12. Pontos de atenção e problemas conhecidos

1. **Valores fixos em "Contas Correntes PF":** `executarContasCorrentesPF` usa URLs, usuário (`m627529`), agência (`3995`) e ambiente (`TU`) codificados no código, sem ler `tdmLab.*`. O payload é de exemplo e há um `TODO` para substituí-lo pelo payload real do card `cta-003`.
2. **Configurações:** as chaves `tdmLab.*` agora estão declaradas em `contributes.configuration`. A etapa "Contas Correntes PF" ainda não as utiliza.
3. **Troca de senha:** use o comando **TDM: Limpar senha salva**. Uma senha rejeitada com HTTP 401/403 também é removida automaticamente.
4. **Nome do comando:** o ID `tdm-lab.helloWorld` é herdado do template, mas abre o painel de APIs. Renomear exige atualizar `package.json` e `src/extension.ts`.
5. **Usuário fixo em "Contas Correntes PF":** essa etapa sempre autentica com o usuário `m627529`, mesmo que `tdmLab.usuario` tenha outro valor. Se a senha salva pertencer a outro usuário, o login retornará 401.
6. **Credenciais padrão no código:** usuário e agência padrão ficam no código-fonte. Prefira definir os seus em `settings.json`.
7. **Código duplicado:** os dois painéis repetem HTML, CSS e JS. Uma refatoração pode extrair um template comum.
8. **Testes:** só existe um teste de exemplo, sem cobertura da lógica da extensão.
9. **`activationEvents`:** o VS Code já gera automaticamente os eventos `onCommand` para comandos contribuídos, então esses itens são redundantes nas versões atuais.
10. **Arquivo gerado:** `resultado-abertura-contas.json` é gravado na raiz do workspace e pode conter dados sensíveis. Avalie incluí-lo no `.gitignore`.

---

## 13. Solução de problemas

| Sintoma | Causa provável | Solução |
| ------- | -------------- | ------- |
| F5 não abre a janela ou falha no `preLaunchTask` | Dependências não instaladas ou erro de build | Rode `npm install` e `npm run compile` e corrija os erros exibidos. |
| Comandos **TDM** não aparecem na Command Palette | Bundle `dist/extension.js` ausente ou janela errada | Compile o projeto e use a janela **[Extension Development Host]**. |
| `Falha no login (HTTP ...)` | API de login indisponível ou credenciais inválidas | Confirme que o serviço em `http://localhost:4200` está no ar e que usuário/senha estão corretos. |
| `fetch failed` / `ECONNREFUSED` | Backend não está rodando | Suba os serviços em `localhost:4200` e `localhost:3000`. |
| `Token não retornado pela API de login` | Formato de resposta diferente do esperado | O código procura `token`, `access_token`, `data.token` e `data.access_token`. Ajuste conforme a API. |
| `Senha não informada` | Senha nunca cadastrada ou prompt cancelado | Execute a jornada do painel de APIs e informe a senha. |
| `Falha no login (HTTP 401)` / `TDM_LOGIN_UNAUTHORIZED` | Usuário ou senha inválidos | A senha salva é removida automaticamente. Confira `tdmLab.usuario` nas Settings e execute a jornada de novo para informar a senha correta. Para forçar a limpeza, use **TDM: Limpar senha salva**. |
| Alterações no código não aparecem | Janela de desenvolvimento não recarregada | Use `Ctrl+R` na janela **[Extension Development Host]**. |
| `npm test` falha ao baixar o VS Code | Sem acesso à internet ou proxy | Configure o proxy ou rode os testes com acesso à rede. |

---

## Referências

- [Extension API](https://code.visualstudio.com/api)
- [Extension Guidelines](https://code.visualstudio.com/api/references/extension-guidelines)
- [Webview API](https://code.visualstudio.com/api/extension-guides/webview)
- [Testing Extensions](https://code.visualstudio.com/api/working-with-extensions/testing-extension)
- [Publishing Extensions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)
