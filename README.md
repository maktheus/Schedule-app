# Schedule-app

Coleta de disponibilidade para marcar apresentações de 3 grupos (A, B, C) + professor.
Alunos respondem por link; o monitor vê em `/admin` quais horários servem para quais grupos.

## Rodar

```bash
ADMIN_PASSWORD=suasenha node server.js   # precisa de Node >= 22.13, sem npm install
```

- Alunos/professor: `http://localhost:3000/`
- Monitor: `http://localhost:3000/admin`
- Dados: SQLite em `data/app.db` (mude com `DB_FILE`; porta com `PORT`).
- Sem `ADMIN_PASSWORD`, uma senha aleatória é impressa no console.

## Fluxo

1. Monitor cadastra os horários candidatos em `/admin` (padrão: 08:00–22:00 em blocos de 1h; "+ Semana" cria seg–sex
   de uma vez) e, opcionalmente, o tamanho de cada grupo.
2. Manda o link `/` no WhatsApp. Cada pessoa informa nome, email, grupo (ou Professor), se consegue
   presencial/remoto/tanto faz e marca os horários. Responder de novo com o mesmo email substitui a resposta anterior.
3. O painel mostra:
   - **Planos possíveis:** todas as formas de dividir as equipes em sessões (cada uma separada, duas juntas,
     as três juntas), com um horário sem sobreposição por sessão e o professor presente. Menos sessões primeiro.
   - **Equipes juntas × horários:** para cada combinação de equipes, onde todos conseguem (🏫 todos podem presencial).
   - **Melhores horários:** ranking por equipes completas e pessoas disponíveis.
   - Grade por horário, respostas completas (email, modalidade, horários marcados) e exportação CSV.
   Se nenhum professor responder, a presença dele não é exigida (o painel avisa).

## Testes

```bash
npm test
```

## Deploy

O `Dockerfile` roda em qualquer lugar; o banco fica em `/data/app.db`, então **monte um volume em `/data`**
(sem isso, os dados somem a cada deploy). Defina `ADMIN_PASSWORD`.

- **Render:** New → Blueprint → aponte para este repositório (usa `render.yaml`; plano pago por causa do disco).
- **Fly.io:** `fly launch` + `fly volumes create data --size 1` + montar em `/data` + `fly secrets set ADMIN_PASSWORD=...`.
- **VPS:** `docker build -t schedule . && docker run -d -p 80:3000 -v schedule-data:/data -e ADMIN_PASSWORD=... schedule`.
