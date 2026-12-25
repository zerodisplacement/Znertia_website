export default {
  async fetch(request, env, ctx) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    // Handle browser CORS preflight cleanly
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405, headers: corsHeaders });
    }

    // Only job: log the country in D1 and finish in < 1 ms
    if (env.DB) {
      const country = request.cf?.country || "XX";
      ctx.waitUntil(
        env.DB.prepare("INSERT INTO downloads (country) VALUES (?)")
          .bind(country)
          .run()
          .catch((err) => console.error("D1 insert failed:", err))
      );
    }

    return new Response(null, { status: 204, headers: corsHeaders });
  },
};
