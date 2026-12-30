import {createRequire} from "node:module";import {execSync} from "node:child_process";
const req=createRequire(execSync("npm root -g").toString().trim()+"/x.js");const {chromium}=req("playwright");
const b=await chromium.launch();const errs=[];const O={viewport:{width:390,height:844},locale:"pt-BR",hasTouch:true,isMobile:true};
const mk=async(o={})=>{const c=await b.newContext({...O,...o});const p=await c.newPage();p.setDefaultTimeout(8000);p.on("pageerror",e=>errs.push(e.message));p.on("console",m=>m.type()==="error"&&errs.push(m.text()));await p.goto((process.env.BASE??"http://localhost:8799"));return p};
const shot=(p,n,full)=>p.waitForTimeout(450).then(()=>p.screenshot({path:`/tmp/claude-0/s/386900929449/scratchpad/${n}.jpg`,type:"jpeg",quality:60,fullPage:!!full}));
const ov=async(p,n)=>{const w=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);if(w[0]>w[1])errs.push("overflow "+n+w)};
const p=await mk();const F=(l,x=p)=>x.getByLabel(l,{exact:false}).first();const B=(n,x=p)=>x.getByRole("button",{name:n}).first();const gone=()=>p.locator("dialog").waitFor({state:"detached"});
try{
await F("Código de ativação").fill("ZBCZ9-ZUHSF-W9JHV-X7GJE");await F("Seu nome").fill("Admin Teste");await F("Usuário").fill("admin");await F("Senha").fill("password1");await shot(p,"setup");await B("Criar conta").click();
await B("Já guardei").click();await p.getByText("Resultado").first().waitFor();
const tab=n=>p.locator("nav.tabs button",{hasText:n}).click();
await tab("Mais");const temps=[];
for(const [n,u] of [["Joe Exemplo","joe"],["Kim Exemplo","kim"]]){await B("Adicionar").click();await F("Nome").fill(n);await F("Telefone").fill("(305) 555-0100");await F("Veículo").fill("Black SUV");await p.locator("dialog").getByText("Dar acesso ao aplicativo").click();await p.locator("dialog").getByLabel("Usuário").fill(u);await B("Salvar").click();temps.push(await p.locator(".access dd").nth(1).textContent());await B("Pronto").click()}
await tab("Turo");
for(const [n,a,s] of [["Toyota Corolla","420","150"],["Jeep Wrangler Unlimited Sahara","","210,50"]]){await B("Cadastrar carro").click();await F("Marca e modelo").fill(n);await F("Ano").fill("2022");await F("Placa").fill("ABC 123");await F("Parcela mensal").fill(a);await F("Seguro mensal").fill(s);if(!a)await shot(p,"carform");await B("Salvar").click();await gone()}
const add=async(k,v,car,c)=>{await B(k).click();await F("Valor").fill(v);if(c)await p.locator("dialog select").first().selectOption({label:c});await p.locator("dialog select").nth(1).selectOption({index:car});await B("Salvar").click();await gone()};
await add("Nova entrada","1.450,00",1);await add("Nova entrada","980",2);await add("Nova saída","235.75",1,"Manutenção");
await shot(p,"turo",1);await ov(p,"turo");
await tab("Uber");await add("Nova entrada","612.40",0);
await tab("Corridas");
const ride=async(n,collect)=>{const D=p.locator("dialog");await B("Nova corrida").click();await F("Hora").fill(collect?"02:00":"15:26");await F("Passageiro").fill(n);await F("Telefone").fill("+1 305 555 0101");await F("Detalhes").fill("Curbside, checked luggage");await D.getByPlaceholder("FLL JetBlue 300").fill(collect?"100 Example Ave, Ft. Lauderdale FL 33301":"FLL JetBlue 300");await D.getByPlaceholder("MIA").fill(collect?"MIA":"200 Example Blvd, Boca Raton FL");
if(collect){await F("Recado").fill("One dog. SUV");await B("Motorista recebe").click();await F("Cobrar do").fill("200");await F("Sua comissão").fill("50");await p.locator("fieldset").scrollIntoViewIfNeeded();await shot(p,"rideform")}else{await F("Cliente pagou").fill("95");await F("Você paga").fill("65")}
await B("Salvar").click();for(let i=0;i<2;i++){await D.locator(".offer").nth(i).locator("a",{hasText:"Mensagem"}).evaluate(a=>{a.addEventListener("click",e=>e.preventDefault());a.click()});await D.locator(".offer").nth(i).getByText("Ainda não respondeu").waitFor()}await p.getByText("Ainda não respondeu").first().waitFor();if(collect)await shot(p,"send");await B("Fechar").click()};
await ride("Pessoa Exemplo",false);await ride("Cliente Exemplo",true);await shot(p,"rides");
const j=await mk({locale:"en-US"});await F("Username",j).fill("joe");await F("Password",j).fill(temps[0]);await B("Sign in",j).click();await F("Current password",j).fill(temps[0]);await F("New password",j).fill("driverpass1");await B("Change password",j).click();
await B("Accept",j).waitFor();await shot(j,"offers",1);await B("Accept",j).click();await j.getByText("Your rides").waitFor();await B("Accept",j).click();await j.getByText("New rides for you").waitFor({state:"detached"});await shot(j,"jobs",1);await ov(j,"jobs");
for(let i=0;i<2;i++){await B("Complete ride",j).click();await B("Tap again to complete",j).click();await j.waitForTimeout(700)}
await j.locator("nav.tabs button",{hasText:"Earnings"}).click();await shot(j,"earn");
await p.reload();await p.getByText("Precisa de atenção").waitFor();await shot(p,"home",1);await ov(p,"home");
await tab("Corridas");await B("A acertar").click();await shot(p,"settle");
await p.setViewportSize({width:1280,height:800});await tab("Início");await shot(p,"desk");
await p.setViewportSize({width:390,height:844});await p.emulateMedia({colorScheme:"dark"});await shot(p,"dark");
}catch(e){console.log("STOP",e.message.slice(0,600));await shot(p,"stop")}
console.log("errors",errs);await b.close();
