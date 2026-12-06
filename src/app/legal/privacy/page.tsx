export const metadata = { title: "Confidentialité et RGPD" };

export default function Privacy() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12 text-sm leading-relaxed [&_h2]:mt-8 [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_p]:text-muted [&_li]:text-muted">
      <h1 className="text-2xl font-semibold">Politique de confidentialité et d&apos;usage des données</h1>
      <p className="mt-2">Building Radar aide les professionnels du bâtiment à repérer des projets à partir de données publiques ouvertes.</p>

      <h2>1. Données publiques utilisées</h2>
      <ul>
        <li>Sitadel (SDES) : autorisations d&apos;urbanisme accordées. Les demandeurs particuliers n&apos;y sont pas nommés ; seules les personnes morales le sont.</li>
        <li>DVF (DGFiP) : ventes enregistrées, sans identité d&apos;acheteur ni de vendeur. Toute tentative de réidentification et toute indexation par un moteur de recherche externe sont interdites (art. R112 A-3 du LPF). Les données ne sont accessibles qu&apos;aux utilisateurs connectés.</li>
        <li>DPE (ADEME), BDNB (CSTB), Base Adresse Nationale et cadastre (IGN) : caractéristiques des bâtiments et localisation.</li>
      </ul>

      <h2>2. Ce que Building Radar ne fait pas</h2>
      <ul>
        <li>Aucune recherche, déduction ni affichage de l&apos;identité ou des coordonnées des propriétaires.</li>
        <li>Aucune extraction automatisée (scraping) de portails d&apos;annonces.</li>
        <li>Le score indique un besoin <em>potentiel</em> déduit de données publiques ; il ne signifie pas qu&apos;une personne a besoin de travaux ni qu&apos;elle accepte d&apos;être démarchée.</li>
      </ul>

      <h2>3. Données saisies par les utilisateurs (CRM)</h2>
      <p>Les contacts ne peuvent être enregistrés qu&apos;avec une base légale déclarée (consentement, contrat, intérêt légitime B2B, donnée professionnelle publique) et leur origine. L&apos;utilisateur est responsable de traitement pour ces données ; Building Radar agit en sous-traitant. Une date d&apos;effacement peut être fixée et est appliquée automatiquement.</p>
      <p>Rappel : la prospection par e-mail ou SMS de particuliers requiert leur consentement préalable ; le démarchage téléphonique doit respecter la liste Bloctel.</p>

      <h2>4. Conservation</h2>
      <p>Notifications et journaux : durée choisie dans les paramètres (2 ans par défaut, de 30 jours à 10 ans). Contacts : jusqu&apos;à leur date d&apos;effacement ou la suppression par l&apos;utilisateur. Données brutes Open Data disparues de leur source : purgées après 3 ans.</p>

      <h2>5. Vos droits</h2>
      <p>Depuis les paramètres : export de toutes vos données (format JSON) et suppression définitive de votre compte et des données associées. Les données sont isolées par utilisateur (Row Level Security PostgreSQL).</p>
    </main>
  );
}
