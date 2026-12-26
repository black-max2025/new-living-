// Short multilingual sample text. Every sentence carries a marker token (qx..) so tests can find it in any output, whatever the language.
export const L = {
  ar: { lang: 'ar', dir: 'rtl', title: 'كتاب الاختبار', h1: 'الفصل الأول', h2: 'القسم الثاني', h3: 'فقرة فرعية',
    p: (k) => `القراءة هي الباب الأول إلى المعرفة، ومن خلالها يتعرف الإنسان على العالم ${k}.`,
    quote: (k) => `من جدّ وجد ومن زرع حصد ${k}.`, poem1: (k) => `إذا الشعب يوماً أراد الحياة ${k}a`, poem2: (k) => `فلا بدّ أن يستجيب القدر ${k}b`, note: (k) => `هذه حاشية توضيحية ${k}.`, li: (k) => `عنصر القائمة ${k}`, cap: (k) => `الشكل: صورة تجريبية ${k}` },
  en: { lang: 'en', dir: 'ltr', title: 'Test Book', h1: 'Chapter One', h2: 'Second Section', h3: 'Sub heading',
    p: (k) => `Reading is the first door to knowledge, and through it people come to know the world ${k}.`,
    quote: (k) => `He who seeks shall find ${k}.`, poem1: (k) => `Two roads diverged in a yellow wood ${k}a`, poem2: (k) => `And sorry I could not travel both ${k}b`, note: (k) => `This is an explanatory note ${k}.`, li: (k) => `List item ${k}`, cap: (k) => `Figure: a test picture ${k}` },
  fr: { lang: 'fr', dir: 'ltr', title: 'Livre de test', h1: 'Chapitre premier', h2: 'Deuxième partie', h3: 'Sous-titre',
    p: (k) => `La lecture est la première porte vers la connaissance, été comme hiver, à côté de l'œuvre ${k}.`,
    quote: (k) => `Qui cherche trouve ${k}.`, poem1: (k) => `Demain, dès l'aube, à l'heure où blanchit la campagne ${k}a`, poem2: (k) => `Je partirai, vois-tu, je sais que tu m'attends ${k}b`, note: (k) => `Ceci est une note explicative ${k}.`, li: (k) => `Élément ${k}`, cap: (k) => `Figure : image de test ${k}` },
  es: { lang: 'es', dir: 'ltr', title: 'Libro de prueba', h1: 'Capítulo uno', h2: 'Segunda sección', h3: 'Subtítulo',
    p: (k) => `La lectura es la primera puerta al conocimiento, mañana y siempre, ¿no es así? ${k}.`,
    quote: (k) => `Quien busca encuentra ${k}.`, poem1: (k) => `Caminante, son tus huellas el camino ${k}a`, poem2: (k) => `y nada más; caminante, no hay camino ${k}b`, note: (k) => `Esta es una nota explicativa ${k}.`, li: (k) => `Elemento ${k}`, cap: (k) => `Figura: imagen de prueba ${k}` },
  it: { lang: 'it', dir: 'ltr', title: 'Libro di prova', h1: 'Capitolo primo', h2: 'Seconda parte', h3: 'Sottotitolo',
    p: (k) => `La lettura è la prima porta verso la conoscenza, così come più è perché ${k}.`,
    quote: (k) => `Chi cerca trova ${k}.`, poem1: (k) => `Nel mezzo del cammin di nostra vita ${k}a`, poem2: (k) => `mi ritrovai per una selva oscura ${k}b`, note: (k) => `Questa è una nota esplicativa ${k}.`, li: (k) => `Elemento ${k}`, cap: (k) => `Figura: immagine di prova ${k}` },
  id: { lang: 'id', dir: 'ltr', title: 'Buku uji', h1: 'Bab satu', h2: 'Bagian kedua', h3: 'Subjudul',
    p: (k) => `Membaca adalah pintu pertama menuju pengetahuan, dan melalui itu orang mengenal dunia ${k}.`,
    quote: (k) => `Siapa mencari akan menemukan ${k}.`, poem1: (k) => `Aku ingin mencintaimu dengan sederhana ${k}a`, poem2: (k) => `dengan kata yang tak sempat diucapkan ${k}b`, note: (k) => `Ini adalah catatan penjelasan ${k}.`, li: (k) => `Butir ${k}`, cap: (k) => `Gambar: gambar uji ${k}` },
};
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
