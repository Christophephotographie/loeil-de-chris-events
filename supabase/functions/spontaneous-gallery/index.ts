Deno.serve(() =>
  Response.json(
    { error: "La recherche de photos spontanées est indisponible." },
    {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    },
  )
);
