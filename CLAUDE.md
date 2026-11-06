# Nestworks

Cozy tvornička igra u stilu Modulusa: slažeš obojene blokove u lance, izdaleka uokviriš gotov lanac u modul, a module slažeš u veće module. Stranica igre je `~/github/game-development/igre-i-ideje-za-igre/nestworks.md`.

## Načela

- **Cozy:** bez cijene, poraza, rokova i brzine kao pritiska. Jedini izazov je slaganje blokova.
- **Sve se uvijek spaja:** svaka građevina daje točno jednu punu traku, recept uzima cijele trake, nema razlomaka, razdjelnika ni nusproizvoda. Svaka dva bloka mogu se preklopiti. Nema kombinacije koja ne ide.
- **Prostor nije prepreka:** beskonačna ploča bez otoka i prepreka. Zalijepljena kopija uvijek stane bez preslagivanja.
- **Optimizacija je dobrovoljna:** samo broj strojeva na modulu i na cilju, bez nagrade i kazne.
- **Bez reklama, trackinga, računa i mrežnih poziva.**

## Gate

Ništa se ne dodaje dok Vatra nije odigrao prototip i rekao da je zabavno. Agent zabavu ne može presuditi. Rizik koji se tada provjerava: bez cijene i brzine količina ne znači ništa, pa igra može kliznuti od tvornice prema slagalici.

## Pravila igre

- **Blok:** pravokutnik polja, strane 2, 4, 8 ili 16. Ne pamti gdje je izrezan. Može imati praznih polja.
- **Source:** puna ploha jedne boje, 8×8. Bez ulaza.
- **Cut:** zadržava lijevu, desnu, gornju ili donju polovicu. Blok koji je već širok ili visok 2 prolazi neizrezan.
- **Stack:** gornji ulaz ide preko donjeg. Manji blok se postavlja na jedno od poravnatih mjesta, pa je sve u potencijama dvojke. Kroz prazno polje gornjeg bloka vidi se donji.
- **Join:** dva bloka jedan do drugog ili jedan iznad drugog, gornji ulaz ide prvi. Svaki dobije mjesto dugo kao duži od njih, pa strane ostaju potencije dvojke, a što manji blok ne popuni ostaje prazno. Rezultat dulji od 16 se ne radi: prvi blok prolazi.
- **Module:** okvir oko strojeva koji ostaju gdje jesu. Kad zumiraš van (ispod 18 piksela po polju), povlačenje po ploči crta okvir i pokazuje blok koji izvozi; izdaleka je okvir jedna kutija, a izbliza vidiš strojeve i mijenjaš ih na mjestu. Izvozi samo jedno, pa se okvir s dva kraja ne napravi. Otvoreni ulazi postaju ulazi modula. Okvir je pravokutnik pa uzima sve što pokrije, osim Goala, koji ostaje vani. Svi primjerci dijele jednu definiciju i zauzimaju stvarno mjesto. Okvir oko istih strojeva na istim mjestima kao postojeći modul je taj modul, ne novi, a ako ih spremljena igra ima više, pri učitavanju se spoje u najstariji. Modul smije sadržavati module, ali ne i sam sebe. Remove frame vraća strojeve na ploču.
- **Goal:** jedan, stoji na ploči od početka i ne može se dodati, obrisati ni kopirati. Prima samo traženi blok dok ne primi potreban broj, pa traži idući. Sve ostalo čeka na traci. Nakon zadnjeg cilja prima sve.
- **Ciljevi su ljestvica:** svaki se nadograđuje na ono što je već na ploči, pa se ništa ne baca.
- **Traka:** nosi samo ono što njezin stroj sada radi. Izmjena lanca skida stare blokove, pa ništa ne ostaje zaglavljeno pred Goalom.
- **Dodir:** izlaz koji dodiruje slobodan ulaz spaja se sam kad jedna od građevina stigne na mjesto. Postojeća traka ostaje, a traka skraćena do dodira postaje dodirna veza. Dodirna veza se ne crta i ne pokazuje tok.

## Gdje što živi

- `game.js` - pravila i simulacija, cijeli brojevi, deterministički, bez DOM-a.
- `goals.js` - ljestvica ciljeva, redom.
- `app.js` - crtanje i unos. Ovdje je sve što nije pravilo igre.
- `index.html`, `style.css` - okvir sučelja.
- `test/` - invarijante u Nodeu, bez ovisnosti.
- `DECISIONS.md` - svako odstupanje od dogovora i svaka dizajnerska odluka, jedan redak plus razlog.

Vanilla JS, klasične skripte s globalima, bez build sustava. Igra nema ovisnosti; ESLint i Prettier su samo razvojni alati. Igra je na engleskom: sučelje, nazivi građevina i ciljeva, kod i komentari. Dokumentacija repoa (`CLAUDE.md`, `DECISIONS.md`) je na hrvatskom.

## Pokretanje

- Igra: `preview_start` s imenom `nestworks` (`serve.py`, lokalni server bez cachea na portu 8797). U `app.js` je `S.stack` put od glavne ploče kroz okvire u kojima se radi, a `S.views` drži po jedan pogled za svaku otvorenu kopiju. Radi i otvaranjem `index.html` izravno.
- Testovi: `npm test` u ovom folderu.
- Lint i format: `npx eslint "**/*.{js,mjs}"` i `npx prettier --write "**/*.{js,mjs,json,css,html,md}"`. Hook `.claude/scripts/format-on-save.sh` ih pokreće nakon svake izmjene, ali samo za fileove ovog repoa.

## Versioning

Intent-based model - puna pravila: `~/.claude/knowledge/versioning-intent.md`. Hook: `.claude/hooks/check-version-bump.sh`.

- Version file: `package.json`
- Source koji aktivira guard: `app.js`, `game.js`, `goals.js`, `index.html`, `style.css`
- Source nije u podfolderu nego u korijenu repoa, pa guard gleda točna imena fileova. Novi source file treba dodati u regex u hooku.

Prije nego se išta proglasi gotovim: testovi prolaze, igra je odigrana kroz browser, konzola je bez grešaka.

## Kriteriji prihvaćanja

Kad se igra igra, mora biti istinito:

1. Svaki lanac u ustaljenom stanju daje točno jedan blok po taktu na kraju, koliko god bio velik. Provjerava test.
2. Svih dvanaest ciljeva može se složiti samo od četiri građevine, redom i s jednim Goalom, a na putu iz testa na kraju nijedan stroj na ploči nije višak. Provjerava test.
3. Isti lanac i isti potezi uvijek daju isto stanje simulacije. Provjerava test.
4. Zalijepljena kopija uvijek stane bez preslagivanja. Provjerava test.
5. Modul daje isti blok kao lanac od kojeg je nastao. Provjerava test.
6. Izmjena unutar modula vrijedi za sve primjerke. Provjerava test.
7. Završni cilj 16×16 je naporan bez modula, a s modulima nije. Omjer poteza mjeri test.
8. Reload vraća ploču, module i napredak. Provjerava se igranjem.

## Anti-ciljevi

U prototipu nema arta, izometrije, zvuka ni prijevoda. Testovi čuvaju samo invarijante iz gornjeg popisa i ne smiju pojesti više truda od same igre.
