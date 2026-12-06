import { describe, expect, it } from "vitest";
import { parseNotice, modificationTopic, type BodaccRecord } from "@/lib/connectors/bodacc";
import { buildClaudeCodePrompt, classifyActivity, estimatePrice, parsePurchasePrice, scoreBusiness, WEB_PROFILES, type WebBusinessInput } from "@/lib/engine/web";

const NOW = new Date("2026-12-06T12:00:00Z");

const venteRecord: BodaccRecord = {
  id: "A20260230001",
  dateparution: "2026-12-02",
  familleavis: "vente",
  registre: ["131102758", "131 102 758"],
  cp: "34000",
  ville: "Montpellier",
  url_complete: "https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:A20260230001",
  listepersonnes: JSON.stringify({
    personne: {
      typePersonne: "pm", denomination: "AR'NABI", formeJuridique: "Société en nom collectif",
      capital: { montantCapital: "30000.00", devise: "EUR" },
      administration: "Gérant : NABI Mohamed",
    },
  }),
  listeetablissements: JSON.stringify({
    etablissement: {
      origineFonds: "siège et établissement principal acquis par achat au prix stipulé de 255000.00 euros",
      activite: "exploitation de débit de tabac, confiserie, cadeaux, point presse",
      adresse: { numeroVoie: "32", typeVoie: "Rue", nomVoie: "de l'Aiguillerie", codePostal: "34000", ville: "Montpellier" },
    },
  }),
  acte: JSON.stringify({ dateCommencementActivite: "2026-12-01", vente: { categorieVente: "Mise en activité d'une société suite à achat" } }),
  listeprecedentproprietaire: JSON.stringify({ personne: { typePersonne: "pp", nom: "LETHU", prenom: "David" } }),
};

describe("BODACC", () => {
  it("normalise un rachat de fonds sans conserver de nom de dirigeant ni d'ancien propriétaire", () => {
    const n = parseNotice(venteRecord)!;
    expect(n.siren).toBe("131102758");
    expect(n.kind).toBe("vente");
    expect(n.topic).toBe("takeover");
    expect(n.label).toBe("Rachat d'un fonds de commerce");
    expect(n.name).toBe("AR'NABI");
    expect(n.capitalEur).toBe(30000);
    expect(n.address).toBe("32 Rue de l'Aiguillerie, 34000 Montpellier");
    expect(n.effectiveOn).toBe("2026-12-01");
    const serialized = JSON.stringify(n);
    expect(serialized).not.toContain("NABI Mohamed");
    expect(serialized).not.toContain("LETHU");
  });

  it("utilise le nom commercial d'un entrepreneur individuel", () => {
    const n = parseNotice({
      id: "A1", dateparution: "2026-12-06", familleavis: "creation", registre: ["133479808"],
      listepersonnes: JSON.stringify({ personne: { typePersonne: "pp", nom: "Daïz", prenom: "Anis", nomCommercial: "Anis Daiz Livraison" } }),
      listeetablissements: JSON.stringify({ etablissement: { activite: "livraison de repas à vélo", adresse: { codePostal: "34090", ville: "Montpellier" } } }),
    })!;
    expect(n.isIndividual).toBe(true);
    expect(n.name).toBe("Anis Daiz Livraison");
    expect(n.legalForm).toBe("Entrepreneur individuel");
  });

  it("ignore les modifications sans intérêt (dirigeant, capital)", () => {
    expect(modificationTopic("modification de l'administration")).toBeNull();
    expect(modificationTopic("transfert du siège social.")).toBe("move");
    expect(modificationTopic("modification de la dénomination")).toBe("rebrand");
    expect(modificationTopic("extension de l'activité")).toBe("activity");
  });
});

describe("Score site web", () => {
  const base: WebBusinessInput = {
    name: "Le Bistrot", isIndividual: false, legalForm: "Société par actions simplifiée", capitalEur: 10000,
    nafCode: "56.10A", activity: "restauration traditionnelle", employeesBand: "NN", active: true, diffusible: true,
    events: [{ topic: "creation", label: "Création d'entreprise", publishedOn: "2026-11-20" }],
  };

  it("classe un restaurant récemment créé comme très intéressant, avec chaque point justifié", () => {
    const s = scoreBusiness(base, NOW);
    expect(s.profile.key).toBe("restauration");
    expect(s.score).toBe(33 + 30 + 14);
    expect(s.band).toBe("high");
    expect(s.lines.every((l) => l.fact.length > 0)).toBe(true);
    expect(s.unknowns[0]).toMatch(/site web existant/);
  });

  it("baisse avec l'ancienneté de l'événement", () => {
    const old = scoreBusiness({ ...base, events: [{ ...base.events[0], publishedOn: "2026-02-01" }] }, NOW);
    expect(old.score).toBeLessThan(scoreBusiness(base, NOW).score);
  });

  it("exclut holdings, SCI, entreprises fermées et non diffusibles", () => {
    expect(scoreBusiness({ ...base, legalForm: "Société civile immobilière" }, NOW).band).toBe("excluded");
    expect(scoreBusiness({ ...base, nafCode: "64.20Z", activity: "prise de participations" }, NOW).band).toBe("excluded");
    expect(scoreBusiness({ ...base, active: false }, NOW).band).toBe("excluded");
    const nd = scoreBusiness({ ...base, diffusible: false }, NOW);
    expect(nd.band).toBe("excluded");
    expect(nd.exclusionReason).toMatch(/opposé/);
  });

  it("classe les livreurs de plateforme en faible potentiel même avec un NAF générique", () => {
    expect(classifyActivity({ nafCode: "53.20Z", activity: "livraison de repas à vélo" }).key).toBe("livraison_vtc");
    expect(classifyActivity({ activity: "travaux de plomberie et chauffage" }).key).toBe("artisan_batiment");
  });

  it("lit le prix d'un rachat de fonds", () => {
    expect(parsePurchasePrice("acquis par achat au prix stipulé de 255000.00 euros")).toBe(255000);
    expect(parsePurchasePrice("Création")).toBeNull();
  });
});

describe("Prix et prompt", () => {
  it("ajuste la fourchette selon la taille", () => {
    const p = WEB_PROFILES.restauration;
    expect(estimatePrice({ isIndividual: true, capitalEur: null, employeesBand: null }, p).setup).toEqual([1000, 2150]);
    expect(estimatePrice({ isIndividual: false, capitalEur: 1000, employeesBand: "11" }, p).setup).toEqual([1700, 3500]);
  });

  it("ne met dans le prompt que des faits vérifiés et marque le reste à compléter", () => {
    const p = WEB_PROFILES.sante;
    const prompt = buildClaudeCodePrompt(
      { name: "Cabinet Exemple", legalName: null, legalForm: "Entrepreneur individuel", siren: "123456789", activity: "ostéopathie",
        address: "1 Rue Test, 34830 Jacou", city: "Jacou", createdOn: "2026-10-01", lastEventLabel: "Création d'entreprise", lastEventDate: "2026-10-05" },
      p,
      estimatePrice({ isIndividual: true, capitalEur: null, employeesBand: null }, p),
    );
    expect(prompt).toContain("SIREN : 123 456 789");
    expect(prompt).toContain("[À COMPLÉTER");
    expect(prompt).toMatch(/N'invente AUCUNE information/);
    expect(prompt).toMatch(/déontologiques/);
    expect(prompt).not.toMatch(/undefined|null/);
  });
});

describe("Classement : pas de faux holdings", () => {
  it("garde l'ingénierie, le courtage d'assurance et les SCEA", () => {
    expect(classifyActivity({ nafCode: "71.12B", activity: "ingénierie, gestion de projets, acquisition de biens immobiliers" }).key).toBe("services_pro");
    expect(classifyActivity({ nafCode: "66.22Z", activity: "courtage d'assurances" }).key).toBe("services_pro");
    expect(classifyActivity({ nafCode: "01.21Z", legalForm: "Société civile d'exploitation agricole" }).key).toBe("agriculture");
    expect(classifyActivity({ nafCode: "68.20B", legalForm: "Société par actions simplifiée" }).key).toBe("holding_patrimoine");
    expect(classifyActivity({ nafCode: "00.00Z", activity: "prise de participations dans toutes sociétés" }).key).toBe("holding_patrimoine");
  });
});
