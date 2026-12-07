# Barbearia Moisés — guia de instalação

O sistema tem duas partes no mesmo endereço:
- **Portal do cliente** (`/`): o cliente escolhe barbeiro, serviço, dia e horário, e agenda.
- **Portal do barbeiro** (`/painel/`): agenda, finalizar atendimento, financeiro, clientes, promoções e configurações.

## 1. GitHub
1. Crie um repositório novo, por exemplo `BARBEARIA-MOISES`.
2. Envie o conteúdo do zip (pastas `public`, `functions`, `src` e o arquivo `wrangler.jsonc`).

## 2. Banco de dados (D1)
1. Cloudflare → Storage & Databases → D1 → Create. Nome: `barbearia-moises`.
2. Copie o **Database ID**.
3. No GitHub, abra `wrangler.jsonc` e troque `COLE-AQUI-O-ID-DO-D1` pelo ID copiado.

## 3. Publicar
1. Workers & Pages → Create → Import a repository → escolha `BARBEARIA-MOISES`.
2. Deploy command: `npx wrangler deploy`. Build command: vazio.

## 4. Segredos (Settings → Variables and Secrets, tipo **Secret**)
- `SESSION_SECRET`: texto longo qualquer (32+ caracteres).
- `SETUP_TOKEN`: código de instalação (12+ caracteres).

Depois faça um novo deploy (Deployments → Retry deployment).

## 5. Primeiro acesso
1. Abra `seusite/painel/`.
2. Código de instalação + usuário `MOISES.BARBEIRO` + senha. Esse login é o do dono (vê tudo).
3. Em **Configurações**:
   - Defina o **repasse do Jhon em R$** (o valor que ele paga ao Moisés): por corte finalizado ou valor fixo por mês. Começa em R$ 0.
   - Confira serviços, valores e durações (os iniciais são Corte R$ 45, Barba R$ 45 e Corte + Barba R$ 90: ajuste).
   - Em "Criar acesso para um barbeiro": profissional Jhon, usuário `JHON.BARBEIRO` e a senha dele.
4. Em **Minha conta**, cada barbeiro copia o link do calendário e assina no Google Agenda do Android.

## Financeiro (só o Moisés)
Sub-abas: Resultado por barbeiro, Caixa (atendimentos finalizados entram sozinhos; entradas e saídas manuais exigem justificativa), Contas a pagar e Receitas a receber. O Jhon **não vê o Financeiro** (nem valores de clientes). Todo relatório tem o botão **PDF / compartilhar** (com logo e identidade da barbearia): abre uma página pronta, aí é "Salvar em PDF" ou "Compartilhar".

## Avisos
Qualquer barbeiro publica avisos (aba **Avisos**), sempre marcados com **!**. Escolha se o aviso aparece no site para clientes ou só para a equipe.

## Agenda
Cada barbeiro age só na própria agenda, mas pode escolher "Agenda da barbearia (todos)" para apenas ver. Confirmar, remarcar, redirecionar e finalizar atendimento (o valor entra no Financeiro).

## 6. Lembretes de 1 dia e 2 horas antes
Hoje, sem custo:
- O cliente, ao agendar, toca em **Adicionar ao calendário**: o celular dele passa a avisar 1 dia e 2 horas antes.
- Na aba **Lembretes**, o painel mostra o que está na hora de lembrar; um toque abre o WhatsApp com a mensagem pronta.

Automático (API oficial do WhatsApp Business, da Meta): o código já está pronto e roda a cada 10 minutos.
Para ligar: conta WhatsApp Business Platform, número verificado, três modelos de mensagem aprovados (cada um com 3 variáveis: {{1}} nome, {{2}} dia e hora, {{3}} barbeiro) chamados `confirmacao_agendamento`, `lembrete_24h` e `lembrete_2h`, e os segredos `WA_TOKEN` e `WA_PHONE_ID`. A Meta cobra por conversa e exige aprovação dos modelos.

## 7. Divulgação
- QR Code do endereço do site no espelho da barbearia.
- Link do agendamento no perfil da empresa no Google Maps.
