// Auto Backup do Android: inclui só o banco SQLite (o texto das notas); exclui áudios (limite de 25 MB)
// e SharedPreferences (a chave da OpenAI fica no Keystore e não sobrevive a restore em outro aparelho).
const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const FULL_BACKUP = `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
  <include domain="file" path="SQLite/" />
</full-backup-content>
`;

const DATA_EXTRACTION = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
    <include domain="file" path="SQLite/" />
  </cloud-backup>
  <device-transfer>
    <include domain="file" path="SQLite/" />
    <include domain="file" path="audio/" />
  </device-transfer>
</data-extraction-rules>
`;

module.exports = function withBackupRules(config) {
  config = withDangerousMod(config, [
    'android',
    async (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'memento_backup_rules.xml'), FULL_BACKUP);
      fs.writeFileSync(path.join(dir, 'memento_data_extraction_rules.xml'), DATA_EXTRACTION);
      return c;
    },
  ]);
  return withAndroidManifest(config, (c) => {
    const app = c.modResults.manifest.application[0];
    app.$['android:allowBackup'] = 'true';
    app.$['android:fullBackupContent'] = '@xml/memento_backup_rules';
    app.$['android:dataExtractionRules'] = '@xml/memento_data_extraction_rules';
    return c;
  });
};
