# clima

Previsão de tempo, mar e qualidade do ar para os pontos que o [PraiasHoje](https://praiashoje.com.br) e o relay do FloripaTrip consultam. O job liga o programa oficial do [Open-Meteo](https://github.com/open-meteo/open-meteo), sem modificação, e guarda as respostas no formato da API deles.

```
cron do cPanel (php/clima-cron.php, a cada 3 h)
  -> workflow_dispatch: .github/workflows/relay-clima.yml
       programa do Open-Meteo (Docker) lendo https://openmeteo.s3.amazonaws.com/data/
       node clima/coletar.mjs  -> relay-out/clima/{forecast,marine,air-quality}.json
       node clima/upload.mjs   -> POST api.floripatrip.com/clima-relay-upload.php?api=...
  -> api.floripatrip.com/clima-relay.php?api=forecast|marine|air-quality
```

## Arquivos

| API | pontos | variáveis por hora | período |
|---|---:|---|---|
| `forecast` | 58 | 9, mais o resumo diário | ontem até D+7 |
| `marine` | 43 | 5 | hoje até D+7 |
| `air-quality` | 48 | `european_aqi` | hoje até D+6, vazio depois do fim do modelo |

Cada arquivo é `{ contrato: "clima/1", api, gerado_em, fonte, rodadas, pontos: [{ chave, ...resposta }] }`. `rodadas` diz quando rodou cada modelo. A assinatura HMAC usa a chave `clima-<api>`.

`pontos.json` é cópia das coordenadas do `praias-hoje`: 43 regionais (`<uf>:<cluster>`), 5 praias de Florianópolis (`praia:`) e 10 que só o relay do FloripaTrip usa (`relay-floripa:`). Mudou lá, muda aqui.

## Quando não publica

Falta de qualquer hora exigida (hoje a D+4; no ar, hoje a D+2) derruba o job, e o arquivo anterior continua no ar. Duas lacunas são do próprio modelo de mar e estão em `LACUNAS` (`coletar.mjs`): Baía de Antonina (PR) e litoral médio do RS. A API pública devolve vazio nelas também.

## Versão do programa

A imagem está fixada pelo digest, para nada mudar sozinho. O risco é o inverso: o Open-Meteo pode trocar o nome de um modelo na Amazon, como fez com o ICON em 30/11/2026. A versão parada passaria a usar outro modelo sem dar erro. O aviso "modelo X sem rodada nas últimas 60 horas" no job é o sinal para atualizar.

## Licenças

- Programa: AGPL-3.0, usado sem modificação. Código em https://github.com/open-meteo/open-meteo.
- Dados: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Quem mostra o dado precisa exibir [Weather data by Open-Meteo.com](https://open-meteo.com/) perto dele, com link.
- O [guia de instalação](https://github.com/open-meteo/open-meteo/blob/main/docs/getting-started.md) permite uso comercial de quem roda por conta própria.

## Instalação (uma vez)

1. Gerar uma string aleatória de 40+ caracteres e acrescentar em `/home1/laoneb51/ft-secrets.php`: `putenv('CLIMA_UPLOAD_SECRET=<string>');`
2. Subir `php/clima-relay-upload.php` e `php/clima-relay.php` na raiz de `api.floripatrip.com`.
3. Criar neste repositório os secrets `CLIMA_UPLOAD_URL` (`https://api.floripatrip.com/clima-relay-upload.php`) e `CLIMA_UPLOAD_SECRET` (a mesma string).
4. Disparar o workflow uma vez à mão e abrir `https://api.floripatrip.com/clima-relay.php?api=marine`.
5. Subir `php/clima-cron.php` em `/home1/laoneb51/cron/` e criar no cPanel a entrada que está no topo do arquivo.
