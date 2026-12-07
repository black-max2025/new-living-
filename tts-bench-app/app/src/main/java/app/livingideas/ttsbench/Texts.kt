package app.livingideas.ttsbench

/** Test texts. Eight plain sentences per language: short = 1 sentence, medium = 3, long = 8. */
object Texts {
    val langs = listOf("ar", "en", "id", "fr", "es", "it")
    val names = mapOf("ar" to "Arabic", "en" to "English", "id" to "Indonesian", "fr" to "French", "es" to "Spanish", "it" to "Italian")
    private val s: Map<String, List<String>> = mapOf(
        "ar" to listOf(
            "القراءة عادة هادئة تمنح العقل مساحة للتفكير.",
            "كلما قرأنا أكثر، اتسع أفقنا وازداد فهمنا للناس وللحياة.",
            "ليس المهم أن تنهي الكتاب بسرعة، بل أن يبقى أثره معك بعد الصفحة الأخيرة.",
            "في المساء، حين يهدأ البيت، يجلس الرجل قرب النافذة ويفتح كتابه القديم.",
            "تتحرك الكلمات أمام عينيه ببطء، وكأنها تعود إلى أماكنها التي خرجت منها قبل سنوات.",
            "يقرأ فصلًا واحدًا فقط، ثم يغلق الكتاب ويسأل نفسه عما تعلمه اليوم.",
            "هذه الأسئلة الصغيرة هي التي تحول القراءة من تسلية عابرة إلى تجربة حقيقية.",
            "وفي الصباح التالي يعود إلى الكتاب نفسه، فيجد فيه معنى لم يره من قبل."),
        "en" to listOf(
            "Reading is a quiet habit that gives the mind room to think.",
            "The more we read, the wider our view becomes, and the better we understand other people and ourselves.",
            "What matters is not finishing a book quickly, but keeping its echo with you after the last page.",
            "In the evening, when the house grows calm, he sits by the window and opens his old book.",
            "The words move slowly before his eyes, as if returning to places they left years ago.",
            "He reads a single chapter, closes the book, and asks himself what he learned today.",
            "These small questions turn reading from a passing pastime into a real experience.",
            "The next morning he returns to the same book and finds a meaning he had not seen before."),
        "id" to listOf(
            "Membaca adalah kebiasaan yang tenang dan memberi ruang bagi pikiran untuk berpikir.",
            "Semakin banyak kita membaca, semakin luas pandangan kita dan semakin dalam pemahaman kita tentang orang lain.",
            "Yang penting bukan menyelesaikan buku dengan cepat, tetapi membiarkan gemanya tinggal setelah halaman terakhir.",
            "Pada malam hari, ketika rumah menjadi sunyi, ia duduk di dekat jendela dan membuka buku lamanya.",
            "Kata-kata bergerak perlahan di depan matanya, seolah kembali ke tempat yang ditinggalkannya bertahun-tahun lalu.",
            "Ia hanya membaca satu bab, lalu menutup buku dan bertanya pada dirinya apa yang ia pelajari hari ini.",
            "Pertanyaan-pertanyaan kecil inilah yang mengubah membaca dari hiburan sesaat menjadi pengalaman yang nyata.",
            "Keesokan paginya ia kembali ke buku yang sama dan menemukan makna yang belum pernah dilihatnya."),
        "fr" to listOf(
            "La lecture est une habitude paisible qui laisse à l'esprit de la place pour penser.",
            "Plus nous lisons, plus notre regard s'élargit et mieux nous comprenons les autres et nous-mêmes.",
            "L'important n'est pas de finir un livre vite, mais de garder son écho après la dernière page.",
            "Le soir, quand la maison devient calme, il s'assoit près de la fenêtre et ouvre son vieux livre.",
            "Les mots avancent lentement devant ses yeux, comme s'ils retournaient aux endroits qu'ils avaient quittés il y a des années.",
            "Il ne lit qu'un seul chapitre, puis il ferme le livre et se demande ce qu'il a appris aujourd'hui.",
            "Ces petites questions transforment la lecture, simple passe-temps, en une véritable expérience.",
            "Le lendemain matin, il retourne au même livre et y trouve un sens qu'il n'avait jamais vu."),
        "es" to listOf(
            "Leer es un hábito tranquilo que da a la mente espacio para pensar.",
            "Cuanto más leemos, más se amplía nuestra mirada y mejor comprendemos a los demás y a nosotros mismos.",
            "Lo importante no es terminar un libro rápido, sino conservar su eco después de la última página.",
            "Por la tarde, cuando la casa se calma, se sienta junto a la ventana y abre su viejo libro.",
            "Las palabras avanzan despacio ante sus ojos, como si volvieran a los lugares que dejaron hace años.",
            "Lee un solo capítulo, cierra el libro y se pregunta qué aprendió hoy.",
            "Esas pequeñas preguntas convierten la lectura, un simple pasatiempo, en una experiencia real.",
            "A la mañana siguiente vuelve al mismo libro y encuentra un sentido que antes no había visto."),
        "it" to listOf(
            "Leggere è un'abitudine tranquilla che dà alla mente lo spazio per pensare.",
            "Più leggiamo, più si allarga il nostro sguardo e meglio comprendiamo gli altri e noi stessi.",
            "L'importante non è finire un libro in fretta, ma conservarne l'eco dopo l'ultima pagina.",
            "La sera, quando la casa si calma, si siede vicino alla finestra e apre il suo vecchio libro.",
            "Le parole avanzano lente davanti ai suoi occhi, come se tornassero ai luoghi che avevano lasciato anni prima.",
            "Legge un solo capitolo, chiude il libro e si chiede che cosa ha imparato oggi.",
            "Queste piccole domande trasformano la lettura, semplice passatempo, in una vera esperienza.",
            "La mattina dopo torna allo stesso libro e vi trova un significato che non aveva mai visto."))
    fun short(l: String) = s.getValue(l)[0]
    fun medium(l: String) = s.getValue(l).take(3).joinToString(" ")
    fun long(l: String) = s.getValue(l).joinToString(" ")
    const val arVoweled = "الكِتابُ خَيرُ جَليسٍ في الزَّمانِ، فيهِ تَجِدُ العِلمَ والحِكمةَ والمُتعةَ. وَكُلَّما قَرَأتَ أكثَرَ، اتَّسَعَ أُفُقُكَ وَازدادَ فَهمُكَ لِلحَياةِ. فاجعَلْ لِنَفسِكَ وَقتًا لِلقِراءةِ كُلَّ يَومٍ، وَلَو كانَ قَصيرًا."
    val mixed = mapOf(
        "ar" to "قرأت في كتاب Clean Code فصلًا عن الأسماء الواضحة، ثم انتقلت إلى فصل Refactoring في الكتاب نفسه.",
        "en" to "In the book Les Misérables, the phrase « la vie est un combat » appears twice, and Hugo explains it in the next chapter.",
        "id" to "Saya membaca buku Clean Code dan menemukan bab tentang refactoring yang sangat berguna untuk programmer.",
        "fr" to "Dans le livre Clean Code, l'auteur explique pourquoi les noms comptent, puis il passe au chapitre sur le refactoring.",
        "es" to "En el libro Clean Code, el autor explica por qué importan los nombres y luego pasa al capítulo sobre refactoring.",
        "it" to "Nel libro Clean Code, l'autore spiega perché i nomi contano e poi passa al capitolo sul refactoring.")
    /** Sentence list for the continuous-reading test (cycled). */
    fun sentences(l: String): List<String> = s.getValue(l)
}
