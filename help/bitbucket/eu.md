# Bitbucket Cloud tokena lortu

1. Ireki [zure Atlassian tokenak](https://id.atlassian.com/manage-profile/security/api-tokens) eta aukeratu **Create API token with scopes**.
2. Adierazi izena eta iraungitze-data; hautatu **Bitbucket** aplikazio gisa.
3. Taula irakurtzeko, eman `read:user:bitbucket`, `read:workspace:bitbucket`, `read:repository:bitbucket` eta `read:pullrequest:bitbucket` baimenak.
4. Sortu eta kopiatu tokena, eta itsatsi Repo Board-en. Atlassianek behin bakarrik erakusten du.
5. Basic erabiltzeko, idatzi Atlassianeko kontuaren helbide elektronikoa konektatzean edo tokena berritzean. Utzi hutsik Bearer erabiltzeko. Tokenarekin bakarrik 401 errorea jasotzen baduzu, saiatu helbide elektronikoarekin.

## CI eta Bitbucket Pipelines

Repo Board-ek PRaren commit-aren CI egoerak kontsultatzen ditu
`read:repository:bitbucket` baimenarekin. Egoerarik argitaratu ez bada,
«Daturik ez» erakusten du. `read:pipeline:bitbucket` baimenak Bitbucket
Pipelines-en exekuzioak, urratsak eta logak kontsultatzeko balio du, baina
Repo Board-ek ez ditu oraindik xehetasun horiek kontsultatzen.
Aukerakoa da: gehitzeak ez du CI egoerarik sortzen, ezta pipeline bat konfiguratzen ere.

## Erabileraren araberako baimenak

- **Irakurtzeko soilik:** 3. urratseko lau baimenek profila, lan-eremuak,
  biltegiak, PRak, adarrak eta commit-en CI egoerak irakurtzeko balio dute.
- **Adarrak ezabatzeko:** mantendu lau baimenak eta gehitu **biak**:
  `write:repository:bitbucket` adarrak ezabatzeko eta
  `admin:repository:bitbucket` murrizketak egiaztatzeko.
  Erabiltzaileak idazteko eta administratzaile-sarbidea behar ditu biltegian.
- Tokenaren baimenek ez dituzte erabiltzailearen eskubideak zabaltzen.
  Admin eta Write baimenek ez dute Read automatikoki barne hartzen.
- Admin baimen zabala da; ez eman irakurtzeko soilik. Murrizketetarako sarbiderik
  gabe taulak funtzionatzen du, baina ezabatzea blokeatuta dago segurtasunagatik.
  Adar nagusiak eta babestuak ezin dira ezabatu.
- Ez da `delete:repository:bitbucket` behar adarrak ezabatzeko; biltegiak
  ezabatzeko balio du. Ez eman erabilera honetarako.

Baimenak aldatzen badituzu, sortu token berria eta eguneratu **Kontuak** atalean.
Ikusi [Atlassianen baimen ofizialak](https://support.atlassian.com/bitbucket-cloud/docs/api-token-permissions/).

Zaindu tokena pasahitz bat bezala. Kontsultatu [Atlassianen gida](https://support.atlassian.com/bitbucket-cloud/docs/create-an-api-token/) eta ezeztatu tokena behar ez duzunean.
