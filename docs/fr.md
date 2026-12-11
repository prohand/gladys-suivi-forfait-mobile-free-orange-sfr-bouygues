# Suivi forfait mobile

Suivez dans Gladys la consommation de votre forfait mobile : data consommée et restante, montant hors forfait, jours avant le renouvellement. L'intégration se connecte à l'espace client de votre opérateur (Free Mobile, Orange, SFR, Bouygues Telecom) comme le fait votre navigateur, puis lit la page « ma conso ».

> **Non officiel.** Aucun opérateur ne publie d'API pour ces données. Si l'opérateur change sa page, ajoute un captcha ou demande un code de confirmation (sauf le code SMS de Bouygues Telecom, voir plus bas), la lecture s'arrête et Gladys affiche la raison.

## Opérateurs

| Opérateur        | Connexion                                                            | État                                                       |
| ---------------- | -------------------------------------------------------------------- | ---------------------------------------------------------- |
| Free Mobile      | formulaire de l'espace abonné                                        | pris en charge                                             |
| SFR              | formulaire de connexion SFR (CAS)                                    | pris en charge, sauf quand SFR demande un captcha          |
| Orange           | API de connexion de login.orange.fr                                  | expérimental : la page de consommation peut être illisible |
| Bouygues Telecom | connexion OAuth de l'espace client, code SMS à la première connexion | expérimental : pris en charge                              |

Ces connexions ont été écrites d'après les pages de connexion publiques des opérateurs, sans compte réel pour les essayer : vos retours (réussite ou message d'erreur) sont bienvenus dans les issues.

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **Suivi forfait mobile** et cliquez sur **Installer**.
3. Attendez que le conteneur démarre : l'intégration apparaît dans la liste.

## Configuration

Dans l'onglet **Configuration** de l'intégration :

- **Opérateur** : Free Mobile, Orange, SFR ou Bouygues Telecom.
- **Numéro de la ligne** : le numéro à suivre (`06 12 34 56 78`, `+33 6…`). Il identifie la ligne dans Gladys : changer de mot de passe ou d'opérateur garde le même appareil et son historique.
- **Identifiant** et **mot de passe** de l'espace client (Free Mobile : l'identifiant à 8 chiffres).
- **Code SMS (Bouygues Telecom)** : laissez vide au début. Voir ci-dessous.
- **Nom de la ligne** (facultatif) : le nom de l'appareil, par défaut l'opérateur et le numéro.
- **Intervalle de rafraîchissement** : en minutes, 60 par défaut, 15 au minimum. Chaque lecture est une connexion à l'espace client : les opérateurs bloquent les comptes qui se connectent trop souvent.

Enregistrez : l'intégration lit la ligne tout de suite. Le bouton **Tester la connexion** affiche les chiffres lus, ou la raison de l'échec.

Pour protéger votre compte, un mot de passe refusé ou un code SMS attendu arrête les lectures automatiques jusqu'à la prochaine modification de la configuration. Une erreur réseau est retentée au rafraîchissement suivant, jamais toutes les minutes.

### Bouygues Telecom : le code SMS

À la première connexion, Bouygues Telecom envoie un code par SMS. L'intégration affiche alors « Tapez le code reçu par SMS ».

1. Tapez le code dans le champ **Code SMS**, puis enregistrez (dans les 10 minutes).
2. L'intégration termine la connexion et lit la ligne.
3. Bouygues considère ensuite l'intégration comme un appareil de confiance : les lectures suivantes se font sans nouveau SMS.

Si Bouygues redemande un code plus tard, recommencez avec le nouveau code. Code expiré : enregistrez de nouveau la configuration pour en recevoir un autre.

## Appareil

Dans l'onglet **Découverte**, ajoutez la ligne. Ses fonctionnalités, toutes historisées :

- **Data consommée** (Go) ;
- **Data restante** (Go), absente pour un forfait illimité ;
- **Enveloppe data** (Go) ;
- **Hors forfait** (€) ;
- **Jours avant renouvellement**, quand la page indique la période.

## Scènes et tableaux de bord

**Déclencheurs** (dans une scène, « Quand… ») :

- **Seuil de consommation data atteint** : la ligne a consommé 50, 75, 90 ou 100 % de son enveloppe. Filtrez par seuil ; variables : seuil, pourcentage, data consommée et restante.
- **Nouveau hors forfait** : le montant hors forfait a augmenté. Variables : total et augmentation en €.
- **Forfait renouvelé** : une nouvelle période commence, le compteur revient à zéro. Variable : enveloppe data.
- **Échec de la mise à jour** : l'espace client n'a pas pu être lu. Filtrez par raison (identifiants refusés, captcha, code de confirmation, code SMS à saisir, page non gérée, page illisible, site injoignable).

Les déclencheurs comparent chaque lecture automatique à la précédente : un événement par passage de seuil, aucun au redémarrage de l'intégration.

**Action** (dans une scène, « Faire… ») :

- **Lire la consommation mobile** : lit l'espace client maintenant et transmet aux actions suivantes la data consommée, restante, l'enveloppe, le pourcentage, le hors forfait et les jours avant renouvellement. Exemple : chaque lundi, envoyer un message avec la data restante.

**Widget** de tableau de bord **Consommation du forfait mobile** : jauge de la data consommée, data restante, hors forfait, jours avant renouvellement, ligne, opérateur, heure de la dernière lecture, état de la connexion, et un bouton **Actualiser**.

## Confidentialité

Le mot de passe reste dans la configuration de Gladys et n'est envoyé qu'au site de votre opérateur, en HTTPS. Il n'apparaît jamais dans les journaux. Pour Bouygues Telecom seulement, les cookies de session sont gardés dans le volume `/data` de l'intégration (lisible par elle seule), pour éviter un SMS à chaque lecture. Le mot de passe et l'identifiant n'y sont jamais écrits.

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-suivi-forfait-mobile-free-orange-sfr-bouygues/issues). Indiquez l'opérateur et le message affiché, jamais vos identifiants.
