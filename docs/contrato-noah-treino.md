# Contrato do Noah: adaptar o treino do dia

## Como gravar

Uma linha na tabela `sync_records` do Supabase, na conta do dono do app:

| coluna | valor |
|---|---|
| `user_id` | o id do usuário |
| `store_name` | `adaptacoesTreino` |
| `record_key` | a data do treino, `AAAA-MM-DD`, no horário de São Paulo |
| `data` | o JSON abaixo |
| `deleted` | `false` (`true` cancela a adaptação do dia) |
| `updated_at` | **sempre a hora de agora** |

Use upsert com conflito em `user_id,store_name,record_key`. Só existe uma adaptação por dia: a última gravada vale.

## Formato do `data`

```json
{
  "motivo": "Perna leve de volta, vôlei amanhã",
  "atualizadaEm": "2026-12-19T13:05:00Z",
  "diaFicha": 3,
  "semCardio": true,
  "exercicios": [
    {
      "exercicioId": "agachamento_hack_maquina",
      "series": 2,
      "repsMin": 8,
      "repsMax": 10,
      "rirAlvo": 4,
      "cargaKg": 22.5,
      "nota": "Metade da carga. Desce devagar, sem forçar o fundo."
    },
    {
      "exercicioId": "stiff_halteres",
      "series": 2,
      "repsMin": 8,
      "repsMax": 10,
      "rirAlvo": 4
    },
    {
      "exercicioId": "leg_press_45",
      "series": 2,
      "repsMin": 8,
      "repsMax": 10,
      "rirAlvo": 4
    },
    {
      "exercicioId": "cadeira_flexora_sentada",
      "series": 2,
      "repsMin": 8,
      "repsMax": 10,
      "rirAlvo": 4
    }
  ]
}
```

| campo | obrigatório | regra |
|---|---|---|
| `motivo` | sim | frase curta em português, aparece no topo do treino (até 200 letras) |
| `atualizadaEm` | sim | data e hora ISO. **Mude a cada gravação**, senão o app acha que é a mesma versão |
| `diaFicha` | não | 1 a 4. Qual treino da ficha é este (veja "Dias da ficha"). Sem o campo, fica o dia que o app já escolheria |
| `semCardio` | não | `true` esconde o cardio prescrito |
| `exercicios` | sim | os exercícios de hoje, na ordem de fazer. **O que não estiver na lista fica fora** |
| `exercicioId` | sim | um id da tabela do fim ou de `exerciciosNoah`; não repita |
| `series` | sim | inteiro de 1 a 8 |
| `repsMin`, `repsMax` | sim | inteiros, `repsMin` ≤ `repsMax` |
| `cargaKg` | não | número de 0 a 500, entra exatamente como escrito. Sem o campo, o app usa a carga normal, então **sempre mande a carga** num treino leve |
| `rirAlvo` | não | quantas repetições sobrando (padrão 3) |
| `nota` | não | recado daquele exercício |

Item inválido é ignorado e o app mostra o id que não entendeu.

## O que o app faz

- Antes da primeira série do dia, a versão mais nova entra sozinha.
- Depois que houver série registrada hoje, versão nova só vira um aviso com o botão "Aplicar a nova". Exercício já começado nunca some.
- O dono pode tocar em "Fazer a ficha normal". Uma versão recusada não volta; uma nova, com outro `atualizadaEm`, aparece.
- Séries feitas no treino adaptado ficam no histórico, mas não entram na conta de subir carga nem nos alertas de queda de desempenho.
- Vale só para a data da chave. A ficha não muda.
- Baixada uma vez, funciona sem internet.

## Cadastrar exercício novo

Quando faltar um exercício no catálogo, grave uma linha em `sync_records` com `store_name` = `exerciciosNoah` e `record_key` = o id novo. Mesmo upsert da adaptação, sempre com `updated_at` de agora.

```json
{
  "nome": "Salto lateral no banco",
  "musculoPrimario": "quadriceps",
  "musculosSecundarios": [{ "musculo": "gluteo", "contribuicao": 0.5 }],
  "tipo": "potencia",
  "equipamento": "peso_corporal",
  "incrementoMinimo_kg": 0,
  "observacoesExecucao": "Como fazer, em português simples.",
  "cargaSugerida": { "kg": 0, "texto": "Sem peso pra começar." },
  "prescricaoPadrao": { "series": 3, "repsMin": 3, "repsMax": 5, "rirAlvo": 4, "descansoSegundos": 90 }
}
```

| campo | obrigatório | regra |
|---|---|---|
| `record_key` | sim | letras minúsculas sem acento, números e `_`, até 60. **Não pode ser um id da tabela do fim** |
| `nome` | sim | 3 a 80 letras |
| `musculoPrimario` | sim | `peito`, `costas`, `ombro_anterior`, `ombro`, `deltoide_posterior`, `biceps`, `triceps`, `antebraco`, `quadriceps`, `posterior_coxa`, `gluteo`, `panturrilha` ou `abdomen` |
| `musculosSecundarios` | não | mesmos músculos, `contribuicao` de 0 a 1 |
| `tipo` | sim | `composto_pesado`, `composto_moderado`, `maquina`, `isolador` ou `potencia` (salto e explosão: não conta como volume) |
| `equipamento` | sim | `halteres`, `barra`, `maquina`, `cabos_polias` ou `peso_corporal` |
| `incrementoMinimo_kg` | sim | 0 a 20; 0 quando não tem peso |
| `observacoesExecucao` | não | como fazer, até 600 letras |
| `cargaSugerida` | não | `kg` de 0 a 500 e `texto`. Aparece como "sugestão" só enquanto não houver série registrada; **nunca vira série feita** |
| `prescricaoPadrao` | não | usada quando o exercício entra fora da ficha. `tempo` (opcional) é o ritmo: "2s subindo · 3s descendo" ou, em salto, uma frase curta |

- Não escreva "X% do seu exercício Y" se não houver série de Y no histórico. Sem registro, mande a carga mínima (na barra, 20 kg) e diga que é um começo.
- Cadastre primeiro o exercício e depois a adaptação que usa o id dele.
- Registro com erro é ignorado inteiro. HTML e endereço de imagem não são aceitos.
- `deleted: true` tira o exercício do app, a não ser que ele já tenha série registrada.
- Id que já existe no catálogo do app é ignorado: o catálogo ganha.

### Imagem do exercício

Grave a imagem em texto na mesma tabela, e o app a coloca no bucket com a conta do dono. Não precisa de chave, senha nem acesso ao storage.

| coluna | valor |
|---|---|
| `store_name` | `imagensNoah` |
| `record_key` | o `exercicioId` (do catálogo ou de `exerciciosNoah`) |
| `data` | `{ "webpBase64": "UklGR..." }` |
| `deleted` | `false` |
| `updated_at` | **sempre a hora de agora**: é ela que diz ao app que a imagem é nova |

- Só WebP, até 400 KB (as do app têm uns 35 KB). O base64 pode vir com ou sem `data:image/webp;base64,`.
- Uma linha por exercício. Pra trocar a imagem, grave de novo na mesma linha.
- O app sobe a imagem na próxima vez que for aberto com internet.

## Pode e não pode

Pode: cadastrar, corrigir e tirar exercício em `exerciciosNoah`; mandar imagem de exercício em `imagensNoah`; gravar, corrigir e cancelar a adaptação de hoje ou de um dia futuro; continuar gravando observação (`observacoesTreino`), hábito, cardio e série confirmada como antes.

Não pode: escrever em `ficha`, `protocolo`, `exercicios` ou `perfil`; apagar ou alterar séries já registradas; usar `exercicioId` que não está na tabela do fim nem foi cadastrado em `exerciciosNoah`; adaptar dia que já passou.

Se registrar uma série confirmada num treino adaptado, inclua `"adaptado": true` no `data` da série. Em qualquer gravação, atualize também o `updated_at`, ou o app não baixa a mudança.

A observação do dia **não muda o treino**. Para mudar o treino, use `adaptacoesTreino`.

## Dias da ficha

Vale desde 05/01/2027. Cada treino tem dia certo na semana, não existe mais rodízio:

- 1: Treino A, terça. Peito forte, costas e perna leve
- 2: Treino B, quarta. Costas, braços e ombro (se faltar, cabe na quinta de manhã)
- 3: Treino C, sexta. Peito forte, perna forte e costas
- 4: Treino D, domingo de manhã. Peito leve, costas e bíceps

O objetivo dele é secar e definir, não ficar com músculo grande. O peito tem 10 séries por semana (4, 4 e 2): não aumente. Terça, quarta e sexta têm cardio leve depois da musculação (20 min, e 30 min a partir de 19/01); mantenha, a não ser que ele peça pra tirar.

Segunda e quinta são só vôlei, e sábado é folga total. No domingo, o vôlei vem depois do treino.

Ao adaptar, respeite: peito nunca em dois dias seguidos; perna só na terça e na sexta; nunca dois treinos no mesmo dia. Quem faltou na terça ou na sexta já recebe o supino daquele dia no treino seguinte: o app põe sozinho, então não repita isso na adaptação.

## Ids dos exercícios

| exercicioId | Exercício | Dia da ficha |
|---|---|---|
| `face_pull_polia` | Face pull na polia alta | 1 |
| `puxada_frente_pegada_aberta` | Puxada frente (pegada aberta) | 1 |
| `remada_baixa_maquina` | Remada baixa na máquina/cabo | 1 |
| `supino_inclinado_halteres` | Supino inclinado com halteres (~30°) | 1 |
| `triceps_pulley_corda` | Tríceps pulley com corda | 1 |
| `pullover_cabo` | Pullover no cabo | 2 |
| `puxada_pegada_fechada` | Puxada frente (pegada fechada/triângulo) | 2 |
| `remada_serrote_halter` | Remada serrote (unilateral com halter) | 2 |
| `rosca_direta_barra_w` | Rosca direta com barra W | 2 |
| `rosca_martelo_halteres` | Rosca martelo com halteres | 2 |
| `rotacao_cabo_explosiva` | Rotação explosiva no cabo | 2 |
| `abdominal_polia_alta` | Abdominal na polia alta (cabo) | 3 |
| `crucifixo_inverso_maquina` | Crucifixo inverso na máquina (peck deck invertido) | 3 |
| `elevacao_lateral_maquina` | Elevação lateral na máquina | 3, 5 |
| `lenhador_cabo` | Lenhador explosivo no cabo (de cima pra baixo) | 3 |
| `supino_reto_maquina` | Supino reto na máquina | 3 |
| `triceps_frances_halteres` | Tríceps francês com halteres | 3 |
| `agachamento_salto_smith` | Agachamento com salto no Smith | 4 |
| `agachamento_hack_maquina` | Agachamento hack na máquina | 4 |
| `cadeira_extensora` | Cadeira extensora | 4 |
| `cadeira_flexora_sentada` | Cadeira flexora (sentado) | 4 |
| `leg_press_45` | Leg press 45° | 4 |
| `panturrilha_em_pe_maquina` | Panturrilha em pé na máquina | 4 |
| `salto_vertical_alcance` | Salto vertical com alcance | 4 |
| `stiff_halteres` | Stiff com halteres (RDL) | 4 |
| `crucifixo_cabo_cross` | Crucifixo no cabo (cross-over) | 5 |
| `pinca_anilha` | Pinça com anilha (dedos) | 5 |
| `rosca_scott_maquina` | Rosca Scott na máquina | 5 |
| `rosca_punho_barra` | Rosca de punho com barra | 5 |
| `rosca_inclinada_halteres` | Rosca inclinada com halteres (supinada) | 5 |
| `abdominal_maquina` | Abdominal na máquina | — |
| `afundo_halteres` | Afundo com halteres | — |
| `agachamento_livre_barra` | Agachamento livre com barra | — |
| `box_jump` | Box jump (salto no caixote) | — |
| `cadeira_abdutora` | Cadeira abdutora | — |
| `flexora_em_pe_unilateral` | Cadeira flexora em pé (unilateral) | — |
| `coice_cabo_gluteo` | Coice no cabo (glúteo) | — |
| `crucifixo_invertido_halteres` | Crucifixo invertido com halteres | — |
| `crucifixo_reto_halteres` | Crucifixo reto com halteres | — |
| `desenvolvimento_halteres` | Desenvolvimento de ombro com halteres | — |
| `desenvolvimento_maquina` | Desenvolvimento de ombro na máquina | — |
| `elevacao_pernas_paralelas` | Elevação de pernas (paralelas ou pendurado) | — |
| `elevacao_frontal_halteres` | Elevação frontal com halteres | — |
| `elevacao_lateral_halteres` | Elevação lateral com halteres | — |
| `elevacao_lateral_cabo` | Elevação lateral no cabo | — |
| `elevacao_pelvica_barra` | Elevação pélvica com barra (hip thrust) | — |
| `mesa_flexora` | Mesa flexora | — |
| `panturrilha_leg_press` | Panturrilha no leg press | — |
| `panturrilha_sentado_maquina` | Panturrilha sentado na máquina | — |
| `passada_halteres` | Passada com halteres (afundo caminhando) | — |
| `prancha_isometrica` | Prancha isométrica | — |
| `pogo_com_peso` | Pogo com peso (carga de cada halter) | — |
| `depth_jump_com_peso` | Depth jump com peso (carga de cada halter) | — |
| `pinned_squat` | Pinned squat (agachamento saindo dos pinos) | — |
| `nordic_curl` | Nordic curl | — |
| `remada_cavalinho_tbar` | Remada cavalinho (T-bar) | — |
| `remada_curvada_barra` | Remada curvada com barra | — |
| `rosca_alternada_halteres` | Rosca alternada com halteres | — |
| `rosca_concentrada` | Rosca concentrada | — |
| `rosca_punho_invertida` | Rosca de punho invertida (extensores) | — |
| `supino_reto_barra` | Supino reto com barra | — |
| `triceps_coice_halter` | Tríceps coice com halter | — |
| `triceps_maquina` | Tríceps na máquina | — |
| `triceps_testa_barra_w` | Tríceps testa com barra W | — |
| `peck_deck_maquina` | Voador (peck deck) na máquina | — |
