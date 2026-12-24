/* ============================================================
   FIELD NOTES — photo manifest
   ------------------------------------------------------------
   Generated from Chris's own photographs.

   Each entry points at two derivatives of the same original:
     photos/thumb/NAME.jpg   700px  — the gallery grid
     photos/full/NAME.jpg   1600px  — the full-screen viewer
   The untouched originals live in Portfolio-V1.1-main/images.

   TO ADD A PHOTO
     1. Drop the original alongside the others and run the resize
        (see README, "Adding photos").
     2. Add a p("Your-File.jpg") line to the right list below.

   TO CAPTION ONE
     p("Travel-12.jpg", "morning ferry", "Sydney Harbour")
        caption ---^                       ^--- where it was taken
     Both are optional and only show in the full-screen viewer: the caption
     in handwriting, the place in type beside it. Without them the viewer
     shows the gallery's name.

   TO SHOW ONE BIG
     Add its file name to that gallery's `featured` list. Featured photos
     take two columns, and one of them (picked at random) leads the page.
     Landscape-shaped photos work best; three to five per gallery is plenty.

   TO REMOVE ONE
     Delete its line. Nothing else needs changing.
   ============================================================ */

function p(file, caption, place) {
  return {
    thumb: "photos/thumb/" + file,
    src:   "photos/full/" + file,
    caption: caption || "",
    place: place || "",
    alt: caption ? caption + (place ? ", " + place : "") : "Photograph by Chris Manning",
  };
}

const SITE = {
  name: "Chris Manning",
  tagline: "Photography for people, places & projects",

  dogName: "Felix",

  email: "c.manning@chrisinthewild.com",
  location: "Denver, CO, USA",

  // Visitor counting with GoatCounter (free, no cookies, no consent banner).
  // Put your account code here, e.g. "chrisinthewild" for
  // chrisinthewild.goatcounter.com. Leave it empty and nothing is counted.
  goatcounter: "chrisinthewild",
  // the year fills itself in, so it never goes stale
  copyright: `© ${new Date().getFullYear()} Chris Manning. All rights reserved.`,


  collections: {
    peaks: {
      title: "Peaks & Wilds",
      pageNo: 12,
      blurb: "Mountains, high country, and the light that made me stop walking.",
      featured: ["Landscape-28.jpg", "Landscape-15.jpg", "Landscape-34.jpg", "Landscape-33.jpg"],
      photos: [
        p("Landscape-01.jpg"),
        p("Landscape-02.jpg"),
        p("Landscape-03.jpg"),
        p("Landscape-04.jpg"),
        p("Landscape-05.jpg"),
        p("Landscape-06.jpg"),
        p("Landscape-07.jpg"),
        p("Landscape-08.jpg"),
        p("Landscape-09.jpg"),
        p("Landscape-10.jpg"),
        p("Landscape-11.jpg"),
        p("Landscape-13.jpg"),
        p("Landscape-14.jpg"),
        p("Landscape-15.jpg"),
        p("Landscape-16.jpg"),
        p("Landscape-17.jpg"),
        p("Landscape-18.jpg"),
        p("Landscape-19.jpg"),
        p("Landscape-20.jpg"),
        p("Landscape-21.jpg"),
        p("Landscape-22.jpg"),
        p("Landscape-24.jpg"),
        p("Landscape-25.jpg"),
        p("Landscape-26.jpg"),
        p("Landscape-27.jpg"),
        p("Landscape-28.jpg"),
        p("Landscape-29.jpg"),
        p("Landscape-32.jpg"),
        p("Landscape-33.jpg"),
        p("Landscape-34.jpg"),
        p("Landscape-35.jpg"),
        p("Landscape-36.jpg"),
        p("Landscape-37.jpg"),
        p("Landscape-38.jpg"),
        p("Landscape-39.jpg"),
      ],
    },

    journeys: {
      title: "Journeys",
      pageNo: 24,
      blurb: "Roads, ranges and rooftops, from the Rockies to the Himalaya.",
      featured: ["Travel-01.jpg", "Travel-33.jpg", "Travel-43.jpg", "Travel-51.jpg"],
      photos: [
        p("Travel-01.jpg"),
        p("Travel-02.jpg"),
        p("Travel-03.jpg"),
        p("Travel-06.jpg"),
        p("Travel-07.jpg"),
        p("Travel-08.jpg"),
        p("Travel-09.jpg"),
        p("Travel-10.jpg"),
        p("Travel-11.jpg"),
        p("Travel-12.jpg"),
        p("Travel-13.jpg"),
        p("Travel-14.jpg"),
        p("Travel-15.jpg"),
        p("Travel-16.jpg"),
        p("Travel-17.jpg"),
        p("Travel-18.jpg"),
        p("Travel-19.jpg"),
        p("Travel-20.jpg"),
        p("Travel-21.jpg"),
        p("Travel-22.jpg"),
        p("Travel-23.jpg"),
        p("Travel-24.jpg"),
        p("Travel-25.jpg"),
        p("Travel-26.jpg"),
        p("Travel-27.jpg"),
        p("Travel-28.jpg"),
        p("Travel-29.jpg"),
        p("Travel-30.jpg"),
        p("Travel-31.jpg"),
        p("Travel-32.jpg"),
        p("Travel-33.jpg"),
        p("Travel-34.jpg"),
        p("Travel-35.jpg"),
        p("Travel-36.jpg"),
        p("Travel-37.jpg"),
        p("Travel-38.jpg"),
        p("Travel-39.jpg"),
        p("Travel-40.jpg"),
        p("Travel-41.jpg"),
        p("Travel-42.jpg"),
        p("Travel-43.jpg"),
        p("Travel-44.jpg"),
        p("Travel-45.jpg"),
        p("Travel-46.jpg"),
        p("Travel-47.jpg"),
        p("Travel-48.jpg"),
        p("Travel-49.jpg"),
        p("Travel-50.jpg"),
        p("Travel-51.jpg"),
        p("Travel-52.jpg"),
        p("Travel-53.jpg"),
        p("Travel-54.jpg"),
      ],
    },

    portraits: {
      title: "Good Company",
      pageNo: 36,
      blurb: "The ones who came along, and the ones I met on the way.",
      featured: ["Portrait-03.jpg", "Portrait-12.jpg", "Portrait-30.jpg", "Portrait-21.jpg"],
      photos: [
        p("Portrait-01.jpg"),
        p("Portrait-02.jpg"),
        p("Portrait-03.jpg"),
        p("Portrait-04.jpg"),
        p("Portrait-05.jpg"),
        p("Portrait-06.jpg"),
        p("Portrait-07.jpg"),
        p("Portrait-08.jpg"),
        p("Portrait-09.jpg"),
        p("Portrait-10.jpg"),
        p("Portrait-11.jpg"),
        p("Portrait-12.jpg"),
        p("Portrait-13.jpg"),
        p("Portrait-14.jpg"),
        p("Portrait-15.jpg"),
        p("Portrait-16.jpg"),
        p("Portrait-17.jpg"),
        p("Portrait-18.jpg"),
        p("Portrait-19.jpg"),
        p("Portrait-20.jpg"),
        p("Portrait-21.jpg"),
        p("Portrait-22.jpg"),
        p("Portrait-23.jpg"),
        p("Portrait-24.jpg"),
        p("Portrait-25.jpg"),
        p("Portrait-26.jpg"),
        p("Portrait-27.jpg"),
        p("Portrait-28.jpg"),
        p("Portrait-29.jpg"),
        p("Portrait-30.jpg"),
        p("Portrait-31.jpg"),
        p("Portrait-32.jpg"),
        p("Portrait-33.jpg"),
        p("Portrait-34.jpg"),
      ],
    },
  },

  about: {
    photo: {
      thumb: "photos/thumb/Banner-4.jpg",
      src:   "photos/full/Banner-4.jpg",
      caption: "somewhere with good signage",
      place: "",
      alt: "Chris Manning standing in front of a Chinatown restaurant, camera slung over an orange jacket",
    },
  },
};

/* ------------------------------------------------------------
   Generated by tools/prepare-photos.py: the pixel size of every
   thumb, and its colours (top, middle, bottom). The gallery holds
   each photo's place in its true shape and its own colours before
   the file arrives, so nothing reflows and nothing pops.
   Regenerate after adding photos — see README, "Adding photos".
   ------------------------------------------------------------ */
const THUMB_SIZES = {
  "Banner-4.jpg": [464, 700, "908a7d6b5c5072695e"],
  "Landscape-01.jpg": [700, 472, "dbceca75716d957339"],
  "Landscape-02.jpg": [700, 472, "c7b7b5a69c948b8076"],
  "Landscape-03.jpg": [700, 472, "e3cde2bea2b4ae715b"],
  "Landscape-04.jpg": [700, 472, "bfa4ab45476147415a"],
  "Landscape-05.jpg": [700, 466, "9fa5b0838c964e5241"],
  "Landscape-06.jpg": [700, 466, "7ea7ca8a92a082685a"],
  "Landscape-07.jpg": [700, 466, "d5ccd4827d8b48414e"],
  "Landscape-08.jpg": [700, 466, "d9d0d675758b635961"],
  "Landscape-09.jpg": [700, 466, "d4c5cd856a70675053"],
  "Landscape-10.jpg": [700, 466, "8e949e63746b51603b"],
  "Landscape-11.jpg": [700, 466, "4f7592405057525451"],
  "Landscape-13.jpg": [700, 466, "25282d41424438362f"],
  "Landscape-14.jpg": [700, 466, "1e1f26373637070706"],
  "Landscape-15.jpg": [700, 466, "7077914e5c67496c64"],
  "Landscape-16.jpg": [700, 466, "778b982d412f415437"],
  "Landscape-17.jpg": [466, 700, "a7cfec2f5270102718"],
  "Landscape-18.jpg": [700, 466, "a3bfe32d608a264a4e"],
  "Landscape-19.jpg": [700, 466, "6474922e52551c3b26"],
  "Landscape-20.jpg": [700, 466, "97b0d75e728f394848"],
  "Landscape-21.jpg": [700, 466, "52778641604c254730"],
  "Landscape-22.jpg": [700, 466, "8fafd33f5d810d2b39"],
  "Landscape-24.jpg": [700, 466, "0244763c5f81857b8b"],
  "Landscape-25.jpg": [700, 466, "6887b64f5e820c2430"],
  "Landscape-26.jpg": [700, 466, "0e5c984a729e405f82"],
  "Landscape-27.jpg": [700, 447, "5487ac6b81930e2437"],
  "Landscape-28.jpg": [700, 466, "365b78495c6f0d2c35"],
  "Landscape-29.jpg": [700, 466, "5a80a50e2c38284355"],
  "Landscape-32.jpg": [466, 700, "3232203a3b3063645b"],
  "Landscape-33.jpg": [700, 466, "6a889f624d314e3a22"],
  "Landscape-34.jpg": [700, 250, "5484b53e4757475e72"],
  "Landscape-35.jpg": [700, 466, "a4b5bf58472a66411e"],
  "Landscape-36.jpg": [466, 700, "8e888d916f5329292b"],
  "Landscape-37.jpg": [700, 466, "7283924e514f383123"],
  "Landscape-38.jpg": [700, 466, "c8ced98a98ab3a434b"],
  "Landscape-39.jpg": [700, 466, "99a0a788857f92938c"],
  "Portrait-01.jpg": [700, 525, "a68e63635b4f755b55"],
  "Portrait-02.jpg": [700, 436, "4841465a5057786e72"],
  "Portrait-03.jpg": [700, 466, "8c919c826359a07361"],
  "Portrait-04.jpg": [700, 466, "b7a7c1998588474632"],
  "Portrait-05.jpg": [700, 466, "b7ada9a99b8a978d80"],
  "Portrait-06.jpg": [700, 466, "c0a792ae96879c8473"],
  "Portrait-07.jpg": [700, 466, "aba595ab8f6d837358"],
  "Portrait-08.jpg": [466, 700, "8a7676896f6d8b7373"],
  "Portrait-09.jpg": [466, 700, "6427738d25955b0f61"],
  "Portrait-10.jpg": [466, 700, "4a5a774b3d6b55215e"],
  "Portrait-11.jpg": [466, 700, "1663a64b5142363429"],
  "Portrait-12.jpg": [700, 466, "7caed36678934b5968"],
  "Portrait-13.jpg": [700, 466, "9a9da88773646b5c56"],
  "Portrait-14.jpg": [700, 466, "a3b5c767758146555c"],
  "Portrait-15.jpg": [700, 466, "03558e7f85936a6462"],
  "Portrait-16.jpg": [700, 466, "0345766472846e6769"],
  "Portrait-17.jpg": [466, 700, "909cbe67697c484f57"],
  "Portrait-18.jpg": [700, 471, "215e974a6184454b55"],
  "Portrait-19.jpg": [700, 466, "3a5677656d7d545a68"],
  "Portrait-20.jpg": [466, 700, "2556868e8f9a8c8586"],
  "Portrait-21.jpg": [700, 466, "1e42656568755e5d67"],
  "Portrait-22.jpg": [700, 466, "9da1b66b6d8a575b79"],
  "Portrait-23.jpg": [700, 466, "93a8c6646d7e6d686e"],
  "Portrait-24.jpg": [700, 466, "8385907071825f6679"],
  "Portrait-25.jpg": [466, 700, "6481ae66606fb9b2be"],
  "Portrait-26.jpg": [700, 466, "c1b9ba9679764f484d"],
  "Portrait-27.jpg": [700, 466, "935f4187604a635346"],
  "Portrait-28.jpg": [468, 700, "2e545b3e63505b6b67"],
  "Portrait-29.jpg": [525, 700, "3d31417a605e524f50"],
  "Portrait-30.jpg": [700, 466, "a9acb28b8381746761"],
  "Portrait-31.jpg": [700, 466, "c3c2c49c938e8c8681"],
  "Portrait-32.jpg": [700, 466, "bfbfc29a938f837d76"],
  "Portrait-33.jpg": [700, 466, "b3b9c08f8e8f635f5c"],
  "Portrait-34.jpg": [700, 466, "a7acb682878d595b5f"],
  "Travel-01.jpg": [700, 525, "7a8dbd46618f4e4f5c"],
  "Travel-02.jpg": [700, 525, "928571766f5d727268"],
  "Travel-03.jpg": [472, 700, "ae9a9f515448948369"],
  "Travel-06.jpg": [466, 700, "72492e533324614b3b"],
  "Travel-07.jpg": [466, 700, "7783a8766f6296744f"],
  "Travel-08.jpg": [700, 466, "d1b483977e552a1e10"],
  "Travel-09.jpg": [700, 466, "dad0c8c3ab96936d47"],
  "Travel-10.jpg": [700, 466, "7e97b7838489907658"],
  "Travel-11.jpg": [700, 466, "7095c88c827ebba68f"],
  "Travel-12.jpg": [700, 466, "7077839c8c779e886c"],
  "Travel-13.jpg": [700, 466, "9290988c7d76808192"],
  "Travel-14.jpg": [475, 700, "407cd64176b05e7fa8"],
  "Travel-15.jpg": [700, 466, "f6e6cb8b7c6c3c4646"],
  "Travel-16.jpg": [700, 466, "838ea6666c7e504f51"],
  "Travel-17.jpg": [466, 700, "423d5361595d574b43"],
  "Travel-18.jpg": [700, 472, "4e706e5a6969858d83"],
  "Travel-19.jpg": [700, 472, "818a8f656863777f76"],
  "Travel-20.jpg": [700, 472, "63808e80705a6b6559"],
  "Travel-21.jpg": [700, 472, "abb6bca7a497afa387"],
  "Travel-22.jpg": [700, 466, "95b0dd7f675f975938"],
  "Travel-23.jpg": [700, 466, "56556781615c180d0f"],
  "Travel-24.jpg": [700, 466, "84818a797274645b5b"],
  "Travel-25.jpg": [466, 700, "94919fa07765534247"],
  "Travel-26.jpg": [700, 466, "707a65708063748a63"],
  "Travel-27.jpg": [466, 700, "6691707e948c9c999a"],
  "Travel-28.jpg": [466, 700, "6d716b675c55534e4f"],
  "Travel-29.jpg": [700, 466, "3c4b6655585e332b2a"],
  "Travel-30.jpg": [700, 466, "5e5b594844463e484b"],
  "Travel-31.jpg": [466, 700, "6f7978747062888787"],
  "Travel-32.jpg": [700, 466, "20301f394436545a4c"],
  "Travel-33.jpg": [700, 466, "30413c274d5c4a5561"],
  "Travel-34.jpg": [700, 466, "89a3da90a8da8da8dc"],
  "Travel-35.jpg": [466, 700, "310b09553c2739312a"],
  "Travel-36.jpg": [700, 466, "1e2c323f4751323d42"],
  "Travel-37.jpg": [700, 466, "275073506b8a7687a3"],
  "Travel-38.jpg": [466, 700, "527bac6f70785c5d5a"],
  "Travel-39.jpg": [466, 700, "60749a8a76725e5657"],
  "Travel-40.jpg": [700, 466, "6889b14d546e45383d"],
  "Travel-41.jpg": [466, 700, "1e537d526372828591"],
  "Travel-42.jpg": [700, 466, "28669f4b6a8e182733"],
  "Travel-43.jpg": [700, 466, "28497d7084a6554e5d"],
  "Travel-44.jpg": [700, 679, "9badc461636f515b68"],
  "Travel-45.jpg": [700, 466, "4c5d6a3d484a2b3535"],
  "Travel-46.jpg": [700, 348, "1f302b2b38367a6d68"],
  "Travel-47.jpg": [700, 466, "b2a7ac7f83922d363d"],
  "Travel-48.jpg": [700, 287, "da9b6a93614c130e0c"],
  "Travel-49.jpg": [700, 466, "935f4187604a635346"],
  "Travel-50.jpg": [466, 700, "96a8bb71879a494c50"],
  "Travel-51.jpg": [700, 466, "bdaaba85818a1a3522"],
  "Travel-52.jpg": [700, 466, "6e6963565148736e68"],
  "Travel-53.jpg": [525, 700, "8a6a60715c571c2e47"],
  "Travel-54.jpg": [700, 466, "7587a37671706f6b66"],
};

for (const col of Object.values(SITE.collections)) {
  for (const ph of col.photos) {
    const d = THUMB_SIZES[ph.thumb.split("/").pop()];
    if (!d) continue;
    ph.ar = d[0] / d[1];
    ph.tw = d[0];                                     // the thumb's width, for srcset
    if (d[2]) {
      ph.mid = "photos/mid/" + ph.thumb.split("/").pop().replace(/\.jpg$/, ".webp");
      ph.tint = d[2].match(/.{6}/g).map((c) => "#" + c);   // top, middle, bottom
    }
  }
}
