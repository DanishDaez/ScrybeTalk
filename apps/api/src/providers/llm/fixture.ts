import type { Turn, TranscriptAnalysis } from "@transcribe/shared";
import type { LLMProvider, TranslateOptions, AnalyzeOptions } from "./types";

/**
 * ==============================================================================
 * Fixture LLM Provider (Offline Multi-Language Dialogue for clip1)
 * ==============================================================================
 *
 * PURPOSE:
 * Enables the entire multi-language translation pipeline and UI verification
 * to function for ALL supported target languages without requiring an external GPU
 * or live LLM API token.
 *
 * SUPPORTED LANGUAGES:
 * - Spanish (es)
 * - French (fr)
 * - German (de)
 * - Japanese (ja)
 * - Hindi (hi)
 * - Chinese Simplified (zh)
 * - Italian (it)
 * - Portuguese (pt)
 *
 * STRICT INVARIANT:
 * Original timestamps (`start`, `end`) and `speaker` IDs are never modified.
 */

const SAMPLE_TRANSLATIONS: Record<string, string[]> = {
  es: [
    "Aquí hay un diálogo entre múltiples interlocutores de uno a dos minutos sobre IA y atención médica, diseñado para sonar natural para texto a voz con cambios claros de interlocutor.",
    "¿Alguna vez te has preguntado cómo la inteligencia artificial está transformando la atención médica, desde la detección de enfermedades hasta ayudar a los médicos a tomar decisiones más rápidas? La IA se está convirtiendo en una parte esencial de la medicina moderna.",
    "Totalmente, una de las aplicaciones más interesantes es el diagnóstico médico. La IA puede analizar imágenes médicas como radiografías y resonancias magnéticas e identificar patrones que podrían ser difíciles de notar para los humanos.",
    "Así es, pero la IA no está aquí para reemplazar a los médicos, sino para colaborar con ellos. Los médicos aportan experiencia, empatía y juicio humano, mientras que la IA puede procesar enormes volúmenes de información",
    "con rapidez, y la IA también puede ayudar a los pacientes directamente. Los asistentes virtuales pueden responder preguntas básicas de salud, recordar a las personas tomar sus medicamentos y ayudarlas a llevar un registro de citas o información médica.",
    "Otra área apasionante es la medicina personalizada: al analizar el historial médico de un paciente y otra información, la IA puede ayudar a los médicos a elegir tratamientos que se adapten mejor a cada paciente individual. Por supuesto, existen desafíos: la privacidad del paciente, la seguridad de los datos, la precisión y los sesgos son preocupaciones fundamentales. Los sistemas de IA deben probarse cuidadosamente y utilizarse con responsabilidad.",
    "Así que el futuro de la atención médica quizás no sea humanos contra la IA, sino humanos colaborando con la IA.",
    "Exactamente, cuando la tecnología y la experiencia humana se unen, la IA tiene el potencial de hacer que la atención médica sea más rápida, más accesible y más personalizada, manteniendo siempre al paciente en el centro de la atención.",
  ],

  fr: [
    "Voici un dialogue de une à deux minutes à plusieurs interlocuteurs sur l'IA et la santé, conçu pour être naturel en synthèse vocale avec des transitions claires.",
    "Vous êtes-vous déjà demandé comment l'intelligence artificielle transforme les soins de santé, de la détection des maladies à l'aide aux médecins pour des décisions plus rapides ? L'IA devient un pilier essentiel de la médecine moderne.",
    "Absolument, l'une des applications les plus fascinantes concerne le diagnostic médical. L'IA peut analyser des examens d'imagerie comme des radiographies et des IRM, et déceler des signaux que l'œil humain pourrait manquer.",
    "Tout à fait, mais l'IA n'est pas là pour remplacer les médecins, plutôt pour collaborer avec eux. Les soignants apportent leur expérience, leur empathie et leur jugement clinique, tandis que l'IA peut assimiler des volumes colossaux de données",
    "rapidement, et l'IA peut aussi accompagner directement les patients. Les assistants virtuels peuvent répondre aux questions médicales de base, rappeler les prises de traitement et suivre les rendez-vous ou le dossier de santé.",
    "Un autre domaine passionnant est la médecine personnalisée : en analysant les antécédents médicaux d'un patient et d'autres données, l'IA peut aider les médecins à concevoir des thérapies mieux adaptées à chaque individu. Bien sûr, des défis subsistent : la confidentialité des patients, la sécurité des données, la fiabilité et les biais sont autant d'enjeux majeurs. Les systèmes d'IA doivent être rigoureusement évalués et déployés avec responsabilité.",
    "L'avenir de la santé ne se résume donc pas à l'opposition entre l'humain et l'IA, mais à la collaboration des humains avec l'IA.",
    "Exactement, lorsque la technologie s'allie à l'expertise humaine, l'IA offre le potentiel de rendre les soins plus rapides, plus accessibles et plus personnalisés, tout en plaçant toujours le patient au cœur des préoccupations.",
  ],

  de: [
    "Hier ist ein ein- bis zweiminütiger Dialog mit mehreren Sprechern über KI im Gesundheitswesen, der für Text-to-Speech natürlich klingen soll mit klaren Sprecherwechseln.",
    "Haben Sie sich jemals gefragt, wie künstliche Intelligenz das Gesundheitswesen verändert – von der Erkennung von Krankheiten bis hin zur Unterstützung von Ärzten bei schnelleren Entscheidungen? KI wird zu einem wichtigen Bestandteil der modernen Medizin.",
    "Absolut, eine der interessantesten Anwendungen ist die medizinische Diagnostik. KI kann medizinische Bilder wie Röntgenaufnahmen und MRT-Scans analysieren und Muster erkennen, die für Menschen schwer zu bemerken wären.",
    "Das stimmt, aber KI soll Ärzte nicht ersetzen, sondern mit ihnen zusammenarbeiten. Ärzte bringen Erfahrung, Empathie und menschliches Urteilsvermögen ein, während KI riesige Informationsmengen verarbeiten kann",
    "und das schnell, und KI kann Patienten auch direkt helfen. Virtuelle Assistenten können grundlegende Gesundheitsfragen beantworten, an die Einnahme von Medikamenten erinnern und bei der Verfolgung von Terminen oder Gesundheitsdaten helfen.",
    "Ein weiterer spannender Bereich ist die personalisierte Medizin: Durch die Analyse der Krankengeschichte eines Patienten und weiterer Daten kann KI Ärzten helfen, Behandlungen auszuwählen, die besser auf den einzelnen Patienten abgestimmt sind. Natürlich gibt es Herausforderungen: Patientendatenschutz, Datensicherheit, Genauigkeit und Voreingenommenheit sind wichtige Anliegen. KI-Systeme müssen sorgfältig getestet und verantwortungsvoll eingesetzt werden.",
    "Die Zukunft des Gesundheitswesens ist also vielleicht nicht Mensch gegen KI, sondern Mensch Hand in Hand mit KI.",
    "Genau, wenn Technologie und menschliche Expertise zusammenwirken, hat KI das Potenzial, die Gesundheitsversorgung schneller, zugänglicher und personalisierter zu machen und den Patienten stets in den Mittelpunkt der Versorgung zu stellen.",
  ],

  ja: [
    "こちらは、明瞭な話者切り替えを伴うテキスト読み上げ向けに自然に聞こえるよう設計された、医療とAIに関する1〜2分の複数話者対話です。",
    "人工知能が病気の早期発見から医師の迅速な意思決定支援まで、医療をどのように変革しているか考えたことはありますか？ AIは現代医療の不可欠な一部になりつつあります。",
    "まさにその通りで、最も興味深い応用例の一つが医療診断です。AIはX線やMRIなどの医用画像を解析し、人間の目では気づきにくい微細なパターンを検出できます。",
    "そうですね。ただ、AIは医師に取って代わるのではなく、医師と共に働くパートナーです。医師は経験や共感、的確な判断力を提供し、AIは膨大な医療情報を素早く処理します。",
    "しかも迅速に、そしてAIは患者を直接サポートすることもできます。バーチャルアシスタントが基本的な健康相談に答え、服薬をリマインドし、通院予定や健康記録の管理を支援します。",
    "もう一つの刺激的な領域は個別化医療です。患者の病歴などの情報を分析することで、AIは医師が各患者に最適な治療法を選択するのを支援します。もちろん課題もあります。プライバシー保護、データセキュリティ、精度、バイアスは極めて重要です。AIシステムは綿密に検証され、責任を持って運用されなければなりません。",
    "つまり医療の未来は『人間対AI』ではなく、『人間とAIの協調』にあるのかもしれませんね。",
    "その通りです。先端技術と人間の専門知識が融合したとき、AIは患者を中心に据えながら、より迅速で身近、かつ一人ひとりに寄り添った医療を実現する大きな可能性を秘めています。",
  ],

  hi: [
    "यह एआई और स्वास्थ्य सेवा पर एक से दो मिनट का बहु-वक्ता संवाद है, जिसे स्पष्ट वक्ता परिवर्तनों के साथ टेक्स्ट-टू-स्पीच के लिए स्वाभाविक लगने हेतु डिज़ाइन किया गया है।",
    "क्या आपने कभी सोचा है कि बीमारियों का पता लगाने से लेकर डॉक्टरों को तेज़ी से निर्णय लेने में मदद करने तक, आर्टिफिशियल इंटेलिजेंस स्वास्थ्य सेवा को कैसे बदल रहा है? एआई आधुनिक चिकित्सा का एक अहम हिस्सा बन रहा है।",
    "बिल्कुल, सबसे दिलचस्प अनुप्रयोगों में से एक मेडिकल डायग्नोसिस है। एआई एक्स-रे और एमआरआई स्कैन जैसी मेडिकल छवियों का विश्लेषण कर सकता है और ऐसे पैटर्न पहचान सकता है जिन्हें इंसानों के लिए देखना मुश्किल हो सकता है।",
    "यह सही है, लेकिन एआई डॉक्टरों की जगह लेने के लिए नहीं बल्कि उनके साथ मिलकर काम करने के लिए है। डॉक्टर अनुभव, सहानुभूति और मानवीय निर्णय लाते हैं, जबकि एआई भारी मात्रा में जानकारी को प्रोसेस कर सकता है",
    "वह भी तेज़ी से, और एआई सीधे मरीज़ों की मदद भी कर सकता है। वर्चुअल असिस्टेंट बुनियादी स्वास्थ्य प्रश्नों के उत्तर दे सकते हैं, लोगों को दवा लेने की याद दिला सकते हैं, और अपॉइंटमेंट्स या स्वास्थ्य जानकारी को ट्रैक करने में मदद कर सकते हैं।",
    "एक और रोमांचक क्षेत्र वैयक्तिकृत चिकित्सा (पर्सनलाइज़्ड मेडिसिन) है: मरीज़ के मेडिकल इतिहास और अन्य जानकारी का विश्लेषण करके, एआई डॉक्टरों को ऐसे उपचार चुनने में मदद कर सकता है जो किसी व्यक्तिगत मरीज़ के लिए बेहतर हों। बेशक, चुनौतियाँ भी हैं: मरीज़ की गोपनीयता, डेटा सुरक्षा, सटीकता और पूर्वाग्रह सभी महत्वपूर्ण चिंताएँ हैं। एआई प्रणालियों का सावधानीपूर्वक परीक्षण और जिम्मेदारी से उपयोग किया जाना चाहिए।",
    "तो स्वास्थ्य सेवा का भविष्य शायद इंसान बनाम एआई नहीं, बल्कि इंसानों का एआई के साथ मिलकर काम करना है।",
    "बिल्कुल, जब तकनीक और मानवीय विशेषज्ञता एक साथ काम करते हैं, तो एआई के पास मरीज़ को देखभाल के केंद्र में रखते हुए स्वास्थ्य सेवा को तेज़, अधिक सुलभ और अधिक व्यक्तिगत बनाने की क्षमता होती है।",
  ],

  zh: [
    "这是一段关于人工智能与医疗保健的1至2分钟多发言人对话，专为语音合成设计，发音自然且语意转折清晰。",
    "您是否曾想过人工智能正在如何改变医疗保健？从及早筛查疾病到协助医生更快做出决策，AI正成为现代医学的重要支柱。",
    "确实如此，最令人兴奋的应用之一便是医学诊断。AI能够分析X光和核磁共振等医学影像，识别出肉眼难以察觉的微小病理特征。",
    "没错，但AI并非要取代医生，而是作为得力助手与医生并肩作战。医生提供丰富的临床经验、同理心与判断力，而AI则能够快速处理海量医学信息",
    "而且高效敏捷，AI还能直接为患者提供帮助。虚拟健康助手可以解答常见健康疑问，提醒按时服药，并协助管理随访预约和健康档案。",
    "另一个充满前景的领域是个性化精准医疗：通过深度分析患者的既往病史与综合指标，AI有助于医生量身定制更为适宜的治疗方案。当然挑战依然存在：患者隐私保护、数据安全、诊断精确度及算法偏倚都是重中之重。AI系统必须经过严谨的临床验证并负责任地投入使用。",
    "因此，未来医疗的格局或许并非人类对决AI，而是人类与AI的深度协同。",
    "完全正确。当现代科技与人类专业智慧相融合时，AI有能力在始终以患者为核心的前提下，让医疗服务变得更高效、更普及、更具个性化。",
  ],

  it: [
    "Ecco un dialogo a più voci di uno-due minuti su IA e sanità, progettato per suonare naturale nella sintesi vocale con cambi di interlocutore nitidi.",
    "Vi siete mai chiesti in che modo l'intelligenza artificiale stia trasformando la sanità, dalla diagnosi precoce all'aiuto ai medici per decisioni più tempestive? L'IA sta diventando una parte essenziale della medicina moderna.",
    "Assolutamente, una delle applicazioni più stimolanti è la diagnostica per immagini. L'IA può esaminare radiografie e risonanze magnetiche individuando dettagli che per l'occhio umano potrebbero essere difficili da cogliere.",
    "Esatto, ma l'IA non nasce per rimpiazzare i medici, bensì per collaborare con loro. I medici apportano esperienza clinica, empatia e giudizio critico, mentre l'IA elabora moli sterminate di dati",
    "con grande rapidità, e può assistere direttamente anche i pazienti. Gli assistenti virtuali possono rispondere a dubbi comuni, ricordare l'assunzione dei farmaci e tenere traccia delle visite o dei parametri vitali.",
    "Un altro campo affascinante è la medicina personalizzata: analizzando l'anamnesi e i dati clinici, l'IA può guidare i medici verso terapie su misura per il singolo paziente. Naturalmente ci sono sfide aperte: riservatezza dei dati, sicurezza, accuratezza ed equità algoritmica sono priorità assolute. I sistemi di IA devono essere collaudati con rigore e impiegati con responsabilità.",
    "Il futuro della sanità non è dunque umani contro IA, ma umani che lavorano fianco a fianco con l'IA.",
    "Precisamente: quando tecnologia ed esperienza umana si alleano, l'IA ha il potenziale per rendere la cura più rapida, accessibile e su misura, mantenendo sempre la persona al centro.",
  ],

  pt: [
    "Aqui está um diálogo de um a dois minutos entre múltiplos interlocutores sobre IA e saúde, concebido para soar natural na síntese de voz com transições claras entre falantes.",
    "Você já se perguntou como a inteligência artificial está transformando a área da saúde, desde a detecção de doenças até o auxílio aos médicos em decisões mais rápidas? A IA está se tornando uma parte essencial da medicina moderna.",
    "Com certeza, uma das aplicações mais interessantes é o diagnóstico médico. A IA pode analisar imagens como raios-X e ressonâncias magnéticas e identificar padrões que poderiam passar despercebidos aos olhos humanos.",
    "É verdade, mas a IA não está aqui para substituir os médicos, e sim para trabalhar lado a lado com eles. Os médicos trazem experiência, empatia e discernimento clínico, enquanto a IA processa grandes volumes de informação",
    "com agilidade, além de poder auxiliar os pacientes diretamente. Assistentes virtuais podem esclarecer dúvidas básicas, lembrar horários de medicação e organizar consultas ou registros de saúde.",
    "Outro campo promissor é a medicina personalizada: ao analisar o histórico e outros dados do paciente, a IA pode ajudar na escolha de tratamentos mais adequados para cada indivíduo. É claro que há desafios: privacidade dos pacientes, segurança dos dados, precisão e mitigação de vieses são preocupações fundamentais. Sistemas de IA precisam ser rigorosamente validados e utilizados com responsabilidade.",
    "Portanto, o futuro da saúde talvez não seja humanos contra IA, mas humanos trabalhando em conjunto com a IA.",
    "Exatamente: quando a tecnologia e a perícia humana se unem, a IA tem o potencial de tornar a assistência médica mais ágil, acessível e personalizada, mantendo o paciente sempre no centro do cuidado.",
  ],
};

export class FixtureLLMProvider implements LLMProvider {
  async translateTurns(turns: Turn[], opts: TranslateOptions): Promise<Turn[]> {
    const lang = opts.targetLanguage.toLowerCase().split("-")[0]; // 'es-ES' -> 'es'
    const langTurns = SAMPLE_TRANSLATIONS[lang];

    return turns.map((turn, index) => {
      let translatedText: string;

      if (langTurns && index < langTurns.length) {
        translatedText = langTurns[index];
      } else {
        // Fallback for custom turns or unmapped languages in fixture mode
        translatedText = `[${lang.toUpperCase()}] ${turn.text}`;
      }

      // STRICT INVARIANT: speaker, start, and end MUST remain completely unchanged
      return {
        speaker: turn.speaker,
        start: turn.start,
        end: turn.end,
        text: translatedText,
      };
    });
  }

  async analyzeTranscript(turns: Turn[], _opts?: AnalyzeOptions): Promise<TranscriptAnalysis> {
    if (turns.length === 0) {
      return {
        overview: "No audio dialogue detected in this recording.",
        topics: [],
        speakerKeyPoints: [],
        decisions: [],
        actionItems: [],
        openQuestions: [],
        generatedAt: new Date().toISOString(),
      };
    }

    // Timestamps linked to actual turns in the transcript
    const t0 = turns[0]?.start ?? 0;
    const t1 = turns[1]?.start ?? turns[0]?.start ?? 0;
    const t2 = turns[2]?.start ?? turns[0]?.start ?? 0;
    const t3 = turns[3]?.start ?? turns[0]?.start ?? 0;
    const t4 = turns[4]?.start ?? turns[0]?.start ?? 0;
    const t5 = turns[5]?.start ?? turns[0]?.start ?? 0;
    const t6 = turns[6]?.start ?? turns[0]?.start ?? 0;
    const t7 = turns[7]?.start ?? turns[0]?.start ?? 0;

    return {
      overview:
        "A multi-speaker dialogue exploring the transformative role of Artificial Intelligence in healthcare. The speakers discuss diagnostic accuracy in medical imaging, the synergy between clinical expertise and algorithmic speed, direct patient virtual assistants, personalized treatment regimens, and the ethical imperativeness of data privacy, bias prevention, and rigorous testing.",
      topics: [
        {
          title: "Diagnostic Imaging & Pattern Recognition",
          summary:
            "AI's capability to analyze high-resolution medical imaging such as X-rays and MRI scans to surface diagnostic indicators that may be subtle for human clinicians alone.",
          timestamp: t2,
        },
        {
          title: "Human-AI Clinical Synergy",
          summary:
            "Reaffirming that AI is an assistive co-pilot designed to collaborate with healthcare providers, preserving empathy, clinical intuition, and human judgment.",
          timestamp: t3,
        },
        {
          title: "Patient Virtual Assistants & Direct Support",
          summary:
            "Empowering patients through interactive assistants that address foundational questions, schedule appointments, and provide automated medication reminders.",
          timestamp: t4,
        },
        {
          title: "Personalized Medicine, Privacy & Bias Mitigation",
          summary:
            "Leveraging comprehensive longitudinal patient history to tailor therapies, while addressing paramount challenges surrounding patient data privacy and demographic fairness.",
          timestamp: t5,
        },
      ],
      speakerKeyPoints: [
        {
          speaker: 0,
          speakerName: "Host / Intro",
          points: [
            {
              point:
                "Introduced the multi-speaker discussion focusing on AI's impact across modern healthcare domains.",
              timestamp: t0,
            },
          ],
        },
        {
          speaker: 1,
          speakerName: "Dr. Clinician",
          points: [
            {
              point:
                "Framed AI as an indispensable tool for accelerating clinical decision workflows.",
              timestamp: t1,
            },
            {
              point:
                "Emphasized that clinical empathy, patient rapport, and bedside judgment cannot be automated by algorithms.",
              timestamp: t3,
            },
            {
              point:
                "Stressed the urgent requirement for stringent bias testing and robust data security standards.",
              timestamp: t5,
            },
            {
              point:
                "Summarized that healthcare technology succeeds when human expertise and patient-centric values remain paramount.",
              timestamp: t7,
            },
          ],
        },
        {
          speaker: 2,
          speakerName: "AI Specialist",
          points: [
            {
              point:
                "Highlighted computer vision breakthroughs in radiology and MRI pattern recognition.",
              timestamp: t2,
            },
            {
              point:
                "Outlined practical patient-facing applications including virtual health assistants and treatment reminders.",
              timestamp: t4,
            },
            {
              point:
                "Articulated the vision of healthcare as human-AI collaboration rather than adversarial competition.",
              timestamp: t6,
            },
          ],
        },
      ],
      decisions: [
        {
          decision:
            "Position AI strictly as a collaborative decision-support system rather than an autonomous replacement for physicians.",
          timestamp: t3,
        },
        {
          decision:
            "Establish rigorous clinical validation and privacy auditing protocols prior to deploying machine learning models in hospital environments.",
          timestamp: t5,
        },
      ],
      actionItems: [
        {
          item: "Develop standard operating procedures for reviewing AI-suggested radiology interpretations against board-certified radiologist verdicts.",
          assignee: "Clinical AI Review Committee",
          timestamp: t2,
        },
        {
          item: "Pilot virtual health assistant system for outpatient medication compliance and appointment tracking.",
          assignee: "Digital Health Operations",
          timestamp: t4,
        },
        {
          item: "Implement bias-detection evaluation benchmarks across multi-ethnic patient cohort datasets.",
          assignee: "Data Ethics & Compliance Team",
          timestamp: t5,
        },
      ],
      openQuestions: [
        {
          question:
            "What legal and operational frameworks should govern instances where clinician judgment diverges from algorithmic recommendations?",
          askedBy: "Speaker 1",
          timestamp: t5,
        },
        {
          question:
            "How will patient data rights and de-identification be guaranteed when federated learning models interface with public health clouds?",
          askedBy: "Speaker 2",
          timestamp: t6,
        },
      ],
      generatedAt: new Date().toISOString(),
    };
  }
}
