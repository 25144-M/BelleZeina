// Supabase Edge Function : analyse d'une photo de signalement avec Claude.
// Déploiement :
//   supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
//   supabase functions deploy analyze-report --no-verify-jwt
import Anthropic from "npm:@anthropic-ai/sdk";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const CATEGORIES = ["dechets", "eclairage", "voirie", "eau", "electricite", "autre"] as const;

const SCHEMA = {
  type: "object",
  properties: {
    category: { type: "string", enum: [...CATEGORIES] },
    severity: { type: "integer", enum: [1, 2, 3, 4, 5] },
    description: { type: "string" },
    is_urban_issue: { type: "boolean" },
  },
  required: ["category", "severity", "description", "is_urban_issue"],
  additionalProperties: false,
};

const SYSTEM = `Tu analyses des photos envoyées par les habitants de Tevragh Zeina (Nouakchott, Mauritanie) pour signaler un problème urbain à la municipalité.

Catégories :
- dechets : ordures, dépôts sauvages, bennes débordantes
- eclairage : lampadaire cassé, éteint ou dangereux
- voirie : nids-de-poule, chaussée ou trottoir abîmés, sable envahissant la route
- eau : fuite, canalisation cassée, coupure d'eau, eaux stagnantes
- electricite : câbles dénudés ou tombés, poteau endommagé, coupure
- autre : tout autre problème urbain

Gravité (1 à 5) :
1 = gêne mineure ; 2 = dégradation visible ; 3 = gêne importante pour le quartier ;
4 = risque pour la santé ou la sécurité ; 5 = danger immédiat (câble électrique au sol, trou profond sur une voie fréquentée, etc.).

Rédige "description" en français, 1 à 2 phrases factuelles décrivant ce qui est visible, utilisables telles quelles par un agent municipal.
Si la photo ne montre pas de problème urbain, mets is_urban_issue à false, category "autre", severity 1.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  try {
    const { image_base64, media_type } = await req.json();
    if (!image_base64 || !media_type) {
      return json({ error: "image_base64 et media_type sont requis" }, 400);
    }

    const client = new Anthropic(); // lit ANTHROPIC_API_KEY

    const response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 2048,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: SCHEMA },
      },
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type, data: image_base64 } },
            { type: "text", text: "Analyse ce signalement." },
          ],
        },
      ],
    });

    if (response.stop_reason === "refusal") {
      return json({ error: "Analyse refusée", details: response.stop_details }, 422);
    }

    const text = response.content
      .filter((b) => b.type === "text")
      .map((b) => (b as { text: string }).text)
      .join("");
    const result = JSON.parse(text);
    return json(result, 200);
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      return json({ error: "Trop de requêtes, réessayez dans un instant." }, 429);
    }
    if (err instanceof Anthropic.APIError) {
      return json({ error: `Erreur API (${err.status})` }, 502);
    }
    console.error(err);
    return json({ error: "Erreur interne" }, 500);
  }
});

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}
