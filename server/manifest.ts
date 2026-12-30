// The PowerPoint manifest for one server address. The server hands it out at /manifest.xml.
import { createHash } from 'node:crypto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The same address always gives the same ID, and two servers never share one, so both can be installed side by side. */
export function addinId(origin: string) {
  const h = createHash('sha256').update('qanda-addin:' + origin).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export function manifest(address: string, id = '', name = 'Q&A') {
  const u = new URL(address);
  if (u.protocol !== 'https:') throw new Error('PowerPoint needs an https address');
  if (id && !UUID.test(id)) throw new Error('ADDIN_ID must be a UUID');
  const label = esc(name + (u.hostname === 'localhost' ? ' (this computer)' : ''));
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<OfficeApp xmlns="http://schemas.microsoft.com/office/appforoffice/1.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="ContentApp">
  <Id>${id || addinId(u.origin)}</Id>
  <Version>1.0.0.0</Version>
  <ProviderName>qanda (open source)</ProviderName>
  <DefaultLocale>en-US</DefaultLocale>
  <DisplayName DefaultValue="${label}"/>
  <Description DefaultValue="Live questions and results on your slides."/>
  <IconUrl DefaultValue="${u.origin}/icon-32.png"/>
  <HighResolutionIconUrl DefaultValue="${u.origin}/icon-64.png"/>
  <SupportUrl DefaultValue="${u.origin}/"/>
  <Hosts><Host Name="Presentation"/></Hosts>
  <DefaultSettings>
    <SourceLocation DefaultValue="${u.origin}/plugin.html"/>
    <RequestedWidth>900</RequestedWidth>
    <RequestedHeight>506</RequestedHeight>
  </DefaultSettings>
  <Permissions>ReadWriteDocument</Permissions>
  <AllowSnapshot>false</AllowSnapshot>
</OfficeApp>
`;
}
