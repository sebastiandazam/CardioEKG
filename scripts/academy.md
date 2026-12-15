# Reproducción de Academia 1.30.0

Desde la raíz del proyecto, con Node compatible con --experimental-strip-types, dependencias npm instaladas y Python con NumPy, SciPy, XGBoost y las dependencias del lector en server/measure. El ZIP original de [PTB-XL 1.0.3](https://physionet.org/content/ptb-xl/1.0.3/) se guarda como ../ptb.zip. Usar un directorio padre de trabajo vacío salvo por ese archivo. Los productos intermedios quedan fuera del proyecto.

```sh
python scripts/academy-cohort.py ../ptb.zip
node --experimental-strip-types scripts/academy-features.mjs
python scripts/academy-fit.py
node --experimental-strip-types scripts/academy-predict.mjs
python scripts/academy-measure.py ../academy-measures.jsonl
node scripts/academy-rules.mjs
python scripts/academy-audit.py ../ptb.zip
node --experimental-strip-types scripts/academy-report.mjs
```

Para evaluar el modelo distribuido, omitir el ajuste tras generar las características. El lector reanuda medidas parciales en orden. Usar un fichero nuevo al cambiar la versión del lector. En el CSV, caso es la posición en el índice a partir de 1. Las anotaciones secundarias conservan incluso los códigos con peso cero. El informe incluye comentarios específicos de esta versión que requieren revisión si cambia la cohorte o el modelo. Mantener una nueva cohorte independiente para futuras decisiones de ajuste.

El modelo exportado se limita a los casos digitales de Academia. Las predicciones se generan sin acceder al índice. El informe utiliza el índice y las anotaciones originales solo tras la predicción. Los identificadores de reglas se agrupan de forma aproximada para la auditoría exploratoria. Los resultados no son probabilidades clínicas.