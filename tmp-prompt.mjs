TÍTULO: Funcionalidades Auxiliares — Alunos Escola Bíblica, Controle de Presença e Acesso Seletivo a Louvores

CONTEXTO:
Aplicativo Voluntia (Next.js + Prisma/PostgreSQL) já possui módulo de louvores, escalas, membros e autenticação. Schema Prisma inclui tabelas `Usuario`, `Musica`, `Escala`, `Culto`. O objetivo é adicionar módulo de Escola Bíblica com alunos, notas e presença, além de refinar o acesso aos louvores baseando-se no relacionamento do usuário com músicos/grupos.

SOLICITAÇÕES:

1. **Cadastro da Escola Bíblica + Notas + Presença**
   - Nova tabela `AlunoEB` (ou `EscolaBiblica`) com campos:
     - `nome` (String)
     - `serie_etario` (String, ex.: "Pré-escola", "1º ao 5º ano", "6º ao 8º ano", "Juvenil")
     - `nome_pai` (String, nullable)
     - `nome_mae` (String, nullable)
     - `usuarioId` (ForeignKey → Usuario, nullable — para ligar ao usuário da igreja se for membro/filho de membro)
   - Nova tabela `AulaEB` (ou `AulaEscolaBiblica`) com campos:
     - `alunoId` (ForeignKey → AlunoEB)
     - `data_aula` (Date)
     - `presente` (Boolean, default: false)
     - `nota` (Float, range 0–10, nullable — apenas para avaliações escolares, não para participação da aula)
   - Rota `POST /api/eb/alunos` que recebe: `nome`, `serie_etario`, `nome_pai`, `nome_mae`, `usuarioId` (opcional). Cria o aluno.
   - Rota `POST /api/eb/aulas` que recebe: `alunoId`, `data_aula`, `presente`, `nota`. Lança a presença e nota para aquela aula daquele aluno.
   - Rota `GET /api/eb/alunos` que lista todos os alunos com suas séries, e opcional filtro por `serie_etario`.
   - Rota `GET /api/eb/presenca/:alunoId` que retorna histórico de presença e notas do aluno (lista de datas, presentes/ausentes, notas).
   - **Sugestão de UI mínima:** tela de listagem para o pastor cadastrar alunos e lançar notas/presença; tela de histórico para os pais verem (protegida por login do pai/mãe ou link individual).

2. **Controle de acesso aos louvores — apenas músicos e grupos ligados**
   - Refinamento existente: título e artista são normalizados (Deus com D maiúsculo, Jesus com J maiúsculo, resto minúsculo).
   - Nova regra de permissão: a rota `GET /api/musicas` e a tela de visualização de louvor só devem exibir/lista louvores que estejam ligados ao grupo do usuário ou que o usuário tenha permissão.
   - Regras específicas:
     - **ADMIN** e **PASTOR**: têm acesso total a todos os louvores (cadastro, edição, visualização).
     - **LIDER_LOUVOR**: tem acesso apenas aos louvores dos grupos que lidera (via relação `Usuario.grupos` → `Grupo` → `Musicas` associadas).
     - **MEMBRO comum**: tem acesso APENAS aos louvores que ele mesmo cadastrou (se houver campo `usuarioId` na tabela `Musica`) **OU** louvores marcados como "publicados" (campo `publicado` Boolean default false). Se nenhum desses, a lista está vazia para esse usuário.
   - Isso substitui a regra anterior de `podeCadastrarMusica`; agora a visualização também é restrita.
   - Implementação: atualizar a query de lista de músicas na rota `/api/musicas` (ou `[id]/page.tsx`) para incluir o `WHERE` baseado no `papelGlobal` do usuário logado (já obtido via `/api/auth/me`).

3. **Sugestão de campos opcionais (nullable)**
   - Todos os novos campos no schema devem ser `nullable: true` para não quebrar instalações existentes.
   - O campo `usuarioId` em `AlunoEB` e `Musica` liga quem cadastrou.

ENTREGÁVEL:
Prompt técnico para o desenvolvedor implementar:
- Atualização do schema Prisma com tabelas `AlunoEB` e `AulaEB` + campos de acesso em `Musica`/`Usuario`.
- Migration `prisma migrate dev add_eb_modules`.
- Novas rotas API: `POST /api/eb/alunos`, `POST /api/eb/aulas`, `GET /api/eb/alunos`, `GET /api/eb/presenca/:alunoId`.
- Refinamento da rota `/api/musicas` (lista) e da página `src/app/musicas/[id]/page.tsx` para respeitar as novas regras de papel (ADMIN/PASTOR = tudo; LIDER_LOUVOR = só seus grupos; MEMBRO = só os que cadastrou ou publicados).
- Atualização da home (`src/app/page.tsx`) para opcionalmente buscar aniversariantes (se ainda não tiver sido implementado) ou ficar limpa.
- UI mínima para cadastro de alunos (pode ser via API direta ou tela simplificada).

PRÓXIMOS PASSOS:
1. Aprovar o prompt.
2. Implementar schema + migration.
3. Implementar rotas API.
4. Atualizar permissões de tela.
5. Testar com dados de exemplo.
