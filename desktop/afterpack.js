// give the .exe its own face and name (pure JavaScript, so it can be done without Windows)
const fs = require('fs'), path = require('path');
exports.default = async c => {
  const R = await import('resedit'), f = path.join(c.appOutDir, c.packager.appInfo.productFilename + '.exe');
  const exe = R.NtExecutable.from(fs.readFileSync(f), { ignoreCert: true }), res = R.NtExecutableResource.from(exe);
  const ico = R.Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'build/icon.ico')));
  const g = R.Resource.IconGroupEntry.fromEntries(res.entries);
  R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.length ? g[0].id : 1, g.length ? g[0].lang : 1033, ico.icons.map(i => i.data));
  const v = R.Resource.VersionInfo.fromEntries(res.entries)[0], L = { lang: 1033, codepage: 1200 };
  v.setFileVersion(0, 1, 0, 0, 1033); v.setProductVersion(0, 1, 0, 0, 1033);
  v.setStringValues(L, { FileDescription: 'Blood of Icetear', ProductName: 'Blood of Icetear', CompanyName: 'Lashlan Hemachandra', LegalCopyright: 'Copyright 2026 Lashlan Hemachandra', OriginalFilename: 'Blood of Icetear.exe', InternalName: 'Blood of Icetear' });
  v.outputToResourceEntries(res.entries); res.outputResource(exe); fs.writeFileSync(f, Buffer.from(exe.generate())); console.log('  named and faced', path.basename(f));
};
