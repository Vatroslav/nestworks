# Odluke

Jedan redak po odluci plus razlog. Novije ide na dno.

- **Igra je na engleskom (Vatra, 6.11.2026.).** Građevine su Source, Cut i Stack umjesto Izvor, Izreži i Preklopi. Prijevod na hrvatski, koji `game-development.md` traži za roditelje, nije u prototipu.
- **Izrezani blok ne pamti položaj, a mjesto bira Stack (odstupanje od prvog prijedloga).** Da blok pamti gdje je izrezan, isti modul ne bi mogao na drugo mjesto i uzorci s ponavljanjem ne bi imali koristi od modula. Građevine ostaju tri, a crvena ploha s plavom četvrtinom i dalje traži 5 strojeva.
- **Nema spajanja bez podloge (odstupanje od prvog prijedloga).** Dvije četvrtine ne spajaju se u polovicu, nego idu na podlogu. Posljedica pomaka položaja na Stack: ispadaju putevi "četiri četvrtine, 15 strojeva" i "dvije polovice, 10 strojeva" iz prvog primjera. Brojke mjerene prije ove odluke (medijani za 4×4 i 8×8) ne vrijede za ova pravila.
- **Trake se ne polažu polje po polje, nego povlačiš vezu od izlaza do ulaza, a put se sam složi.** Polaganje bi bilo druga prepreka uz slaganje blokova. Pomicanje građevine time ne traži popravljanje trake, a Vatri je popravljanje starih grešaka razlog odustajanja od igara.
- **Trake se smiju križati i preklapati.** Bez toga bi prostor opet bio prepreka. Provjeriti igranjem izgleda li to kao zbrka.
- **Građevine se ne okreću: ulazi su uvijek lijevo, izlaz uvijek desno.** Manje poteza, a kasnije olakšava izometriju.
- **Ulazi i izlaz modula fiksni su pri sažimanju.** Prijedlog "promjena ulaza ili izlaza stvara novu verziju" odgođen je dok igranje ne pokaže da treba.
- **Definicija modula u prototipu se ne briše.** Brisanje primjerka ostavlja definiciju na popisu. "Start over" čisti sve. Dorada ako popis postane nepregledan.
- **Više Goal građevina, a svaka prihvaća bilo koji blok.** Nema izbora aktivnog cilja i nema zaključanih ciljeva, jer bi to bila prepreka bez svrhe. Stari lanci ostaju na ploči. Zamijenjeno 6.11.2026. odlukom o jednom Goalu, niže.
- **Simulacija radi samo za ploču koja je na ekranu.** Modul izvana računa rezultat kao funkciju, pa broj primjeraka ne usporava igru. Unutar primjerka vidiš tok s ulazima tog primjerka.
- **Platforma je desktop browser s mišem.** Tvornička igra treba širok ekran i precizan pokazivač. Odstupanje od zadane mobilne PWA iz playbooka `nova-igra`.
- **Repo je privatan.** GitHub Pages nije potreban dok se igra samo lokalno. Odluka se otvara ako prototip prođe gate.
- **Boje su prvih pet iz palete water-sorta.** Tamo je poredak optimiziran tako da svaki prefiks ima najveći razmak, pa ih ne biram od oka.
- **Jedan Goal i ljestvica ciljeva (Vatra, 6.11.2026., nakon prvog igranja).** Vatra: "kad složimo jedan oblik, više nam ne treba. Poanta je da nadograđujemo na prethodnom." Goal stoji na ploči od početka i traži jedan blok u isto vrijeme. Prvih šest koraka je Vatrin primjer doslovno, s tim da je mjesto žute četvrtine (gore lijevo) moj izbor.
- **Goal prima samo traženi blok, ne sve redom do potrebnog broja.** Krivi blok stane na traci i panel kaže zašto, pa se vidi da nije taj, a ništa se ne gubi. Vatra je rekao samo da ne prima više nakon potrebnog broja; ovo proširenje je potvrdio.
- **Nastavak ljestvice je moj: Two Yellow Corners, Blue Bit, Notched Bit, Little Triangle, Triangle on the Flag, Big Triangle.** Stari Corner, Checker, Frame i Stairs se ni na što ne nadograđuju pa su izbačeni. Trokut je ostao jer je sam po sebi nadogradnja (svaki veći su tri manja), a sad sjedi na ranijem bloku: žuti kut iz Two Yellow Corners dovršava ga, pa je na kraju svaki stroj na ploči dio završnog lanca. Mjereno testom: cijela ljestvica 150 strojeva i 87 poteza. Kasniji ciljevi traže više koraka odjednom ili isti dio dvaput, inače bi igra ostala vođeni tutorial.
- **Izmjena lanca skida stare blokove s traka.** Bez toga blok napravljen prije izmjene (npr. kriva polovica) ostane pred Goalom koji ga ne prima i lanac zaglavi. Trake su i dalje simulirane, ali svaka nosi samo ono što njezin stroj sada radi.
- **Nakon zadnjeg cilja Goal prima sve.** Inače bi cijela tvornica stala upravo kad je gotova.
- **Stara spremljena igra se ne prenosi (novi ključ `nestworks-save-v2`).** Prototip, a stara je mogla imati više Goalova i ciljeve kojih više nema.
- **Povlačenje s točke skida njezinu traku (Vatra, 6.11.2026.).** Dok je pokazivač izvan točke, traka je skrivena. Pušteno na praznu ploču: traka je obrisana. Pušteno na ulaz ili izlaz: nova je zamjenjuje. Pušteno na samu točku, na zgradu na koju se ne može spojiti ili na panel, te Esc: ništa se ne mijenja. Isto vrijedi s ulazne strane, jer je povlačenje s ulaza već bilo moguće.
- **Desni klik podnosi pomak do 4 piksela.** Prije je svaki pomak miša, i za piksel, pretvarao klik u pomicanje ploče, pa brisanje desnim klikom nije pouzdano radilo.
