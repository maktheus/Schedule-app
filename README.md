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

1. Monitor cadastra os horários candidatos em `/admin` (e, opcionalmente, o tamanho de cada grupo).
2. Manda o link `/` no WhatsApp. Cada pessoa informa nome + grupo (ou Professor) e marca os horários.
   Responder de novo com o mesmo nome substitui a resposta anterior.
3. O painel mostra, por horário, quantos de cada grupo e o professor conseguem, e sugere um plano
   com um horário distinto (sem sobreposição) para cada grupo, com o professor presente.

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
