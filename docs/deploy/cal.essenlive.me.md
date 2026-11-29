# Déploiement sur cal.essenlive.me

Le déploiement réel est décrit dans le dépôt `homelab` (stack `vps-ovh-deb-vm-01/overcal`, Komodo + Traefik, avec Radicale comme serveur CalDAV interne). L'image est publiée par le workflow « Publish image » à chaque push sur `main` (`ghcr.io/essenlive/web-cal:main` et `:<sha>`). Le compose du homelab l'épingle par digest : pour déployer une version, mettre à jour le digest (PR homelab), puis Pull + Deploy dans Komodo.

## Mise à jour : sauvegarder d'abord

Le volume `/data` contient toutes les bases SQLite (propriétaire, comptes, une base par compte). **Sauvegarder le volume avant de déployer une version qui change le modèle de données.** Au premier démarrage du modèle à comptes, l'ancienne passphrase et les sessions d'appareils deviennent le compte `owner` ; la migration est à sens unique.

## Déploiement autonome

1. Pointer l'enregistrement DNS `cal.essenlive.me` vers le serveur.
2. `cp .env.example .env` puis renseigner `ADMIN_TOKEN` (long, aléatoire, `openssl rand -hex 32`) et `SECRET_KEY` (`openssl rand -base64 32`, à ne plus changer : il chiffre les mots de passe CalDAV stockés).
3. `docker compose up -d --build` : l'app écoute sur `127.0.0.1:3000`, les bases SQLite sont dans le volume `overcal-data` (`/data`).
4. Reverse proxy (exemple Caddy, TLS automatique) :

```
cal.essenlive.me {
    reverse_proxy 127.0.0.1:3000
}
```

## Premier démarrage et comptes

- Dans l'app : Données › **Compte**, saisir l'adresse du serveur, puis `ADMIN_TOKEN` une seule fois pour définir la passphrase du propriétaire. Le jeton n'est jamais conservé dans le navigateur ; l'appareil garde une session révocable (Données › Compte › Appareils connectés).
- Autres comptes : sur invitation uniquement (pas d'inscription ouverte). Le propriétaire génère un lien d'invitation à usage unique (7 jours) ; chaque compte a ses propres réglages, sources et flux.
- Un appareil connecté peut en inviter un autre via le lien de synchronisation P2P (case « donner aussi l'accès à mon compte ») : un code à usage unique est échangé, jamais la passphrase.
- Verrou local (Données › Verrou) : chiffre les réglages du navigateur (AES-GCM). Sans récupération possible.

## Variables d'environnement

| Variable | Rôle |
| --- | --- |
| `ADMIN_TOKEN` | Active le mode serveur ; définit la passphrase du propriétaire, administre les comptes. |
| `SECRET_KEY` | Chiffre les mots de passe CalDAV en base. Ne plus la changer. |
| `WEBCAL_SERVER_DB_PATH` | Base du propriétaire (`/data/webcal-server.sqlite` dans l'image). |
| `WEBCAL_ACCOUNTS_DB_PATH`, `WEBCAL_USERS_DIR` | Base des comptes et dossier des bases par compte ; à garder sur le même volume. |
| `AGGREGATION_INTERVAL_MS` | Cadence d'agrégation (5 min par défaut). |
| `CORS_ORIGINS` | Origines autorisées à appeler `/api/*` depuis un autre site (ex. le client sur Netlify). Vide = même origine. |
| `CALDAV_ALLOWED_HOSTS` | Hôtes CalDAV utilisables par les comptes non propriétaires (ex. `radicale`). Vide = propriétaire seul. |

Le relais de synchronisation P2P est disponible même sans `ADMIN_TOKEN`. Pour qu'un client sans serveur (ex. hébergé sur Netlify) s'en serve, ajouter son origine à `CORS_ORIGINS`.

## CalDAV (Radicale)

Radicale n'est joignable que depuis le réseau interne de la stack (URL du type `http://radicale:5232/<utilisateur>/`). Depuis l'interface, Données › Compte permet d'ajouter un serveur CalDAV (une source par calendrier) et de créer un calendrier (`MKCALENDAR`). Les identifiants Radicale sont propres à chaque compte et restent chiffrés côté serveur ; Overcal ne crée pas d'utilisateurs Radicale (fichier htpasswd géré dans le homelab).

## Scripts et import

Importer une configuration sans passer par l'interface (agit sur les données du propriétaire) :

```
curl -X POST https://cal.essenlive.me/api/admin/import -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" --data @export.json
```

La réponse contient les URL de flux `/api/feed/<token>`. Pour rendre une source inscriptible, ajouter au JSON un tableau `endpoints` :

```json
{ "connectionId": "<id>", "kind": "caldav", "url": "http://radicale:5232/", "username": "overcal", "password": "…", "calendar": "perso" }
```

Créer un événement : `POST /api/events` avec `{ "connectionId", "event": { "title", "start", "end", "allDay" } }` et le même jeton. Les flux `.ics` sont publics mais protégés par leur jeton opaque.
