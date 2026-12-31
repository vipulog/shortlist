-- Run once by the PostgreSQL image on a fresh volume.
\getenv app_password SHORTLIST_DB_PASSWORD
CREATE ROLE shortlist LOGIN PASSWORD :'app_password';
CREATE DATABASE shortlist OWNER shortlist;
