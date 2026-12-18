export function parseCsv(source: string, maxRows = 101) {
  const text = source.replace(/^\uFEFF/, "");
  if (new TextEncoder().encode(text).byteLength > 100_000 || text.includes("\0")) throw new Error("CSV must be text, 100 KB or smaller.");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false, closed = false;
  const field = () => {
    if (cell.length > 500 || row.length >= 30) throw new Error("CSV fields exceed the size limit.");
    row.push(cell); cell = ""; closed = false;
  };
  const record = () => {
    field();
    if (row.some(value => value.trim())) rows.push(row);
    if (rows.length > maxRows) throw new Error("CSV has too many rows.");
    row = [];
  };
  for(let index=0; index<text.length; index++){
    const char=text[index];
    if(quoted){
      if(char==='"'&&text[index+1]==='"'){ cell+='"'; index++; }
      else if(char==='"'){quoted=false;closed=true;}
      else cell+=char;
    }else if(char===",")field();
    else if(char==="\n"||char==="\r"){
      if(char==="\r"&&text[index+1]==="\n")index++;
      record();
    }else if(closed)throw new Error("Unexpected characters after a quoted CSV field.");
    else if(char==='"'){
      if(cell)throw new Error("Quotes inside unquoted CSV fields are invalid.");
      quoted=true;
    }else cell+=char;
  }
  if(quoted)throw new Error("CSV has an unclosed quote.");
  if(cell||row.length||closed)record();
  const headers=rows.shift();
  if(!headers?.length||headers.some(h=>!h.trim())||new Set(headers.map(h=>h.trim().toLowerCase())).size!==headers.length)throw new Error("CSV needs distinct, nonempty column headings.");
  if(rows.some(line=>line.length!==headers.length))throw new Error("Each CSV row must match the header column count.");
  return {headers:headers.map(x=>x.trim()),rows};
}
export const importFields = ["name","website","country","city","industry"] as const;
export type ImportField=typeof importFields[number];
export type ImportRow=Record<ImportField,string>;
export function mapImport(rows:string[][],mapping:Partial<Record<ImportField,number>>):ImportRow[]{
  if(mapping.name===undefined)throw new Error("Map a business name column.");
  if(!rows.length)throw new Error("CSV has no business rows.");
  return rows.map((row,index)=>{
    const values=Object.fromEntries(importFields.map(key=>[key,mapping[key]===undefined?"":row[mapping[key]!]?.trim()??""])) as ImportRow;
    const problem=()=>new Error(`Row ${index+2}: check the business name, website or two-letter country code.`);
    if(!values.name||values.name.length>160||values.city.length>120||values.industry.length>120)throw problem();
    if(values.country&&!/^[a-z]{2}$/i.test(values.country))throw problem();
    values.country=values.country.toUpperCase();
    if(values.website){
      try{
        const url=new URL(values.website);
        if(!["https:","http:"].includes(url.protocol)||url.username||url.password||!url.hostname.includes("."))throw problem();
        values.website=url.href;
      }catch{throw problem();}
    }
    return values;
  });
}
export function exportCsv(rows:readonly (readonly (string|null)[])[]){
  return rows.map(row=>row.map(raw=>{
    const value=raw??"";
    const safe=/^[\s\u0000-\u0020\u200B-\u200D\uFEFF]*[=+\-@＝＋－＠]|^[\t\r\n]/.test(value) ? "'"+value : value;
    return '"'+safe.replaceAll('"','""')+'"';
  }).join(",")).join("\r\n")+"\r\n";
}
