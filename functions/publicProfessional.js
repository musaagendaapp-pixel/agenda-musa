/** Campos explicitamente permitidos no catálogo público de profissionais. */
function toPublicProfessionalProfile(id, professional) {
  if (!id || !professional || professional.active === false) return null;

  return {
    id: String(id),
    establishment_id: String(professional.establishment_id || ""),
    nome: String(professional.nome || "Profissional").slice(0, 120),
    cargo: String(professional.cargo || professional.especialidade || "Profissional").slice(0, 120),
    especialidade: professional.especialidade ? String(professional.especialidade).slice(0, 120) : "",
    foto: professional.foto ? String(professional.foto).slice(0, 2000) : "",
    servicos: Array.isArray(professional.servicos)
      ? professional.servicos.filter((id) => typeof id === "string").slice(0, 100)
      : [],
    // A pausa é necessária para o cálculo público de horários; não inclui dados pessoais.
    break_time: professional.break_time && typeof professional.break_time === "object"
      ? {
        enabled: professional.break_time.enabled === true,
        start: String(professional.break_time.start || ""),
        end: String(professional.break_time.end || ""),
      }
      : { enabled: false, start: "", end: "" },
    active: true,
  };
}

module.exports = { toPublicProfessionalProfile };
