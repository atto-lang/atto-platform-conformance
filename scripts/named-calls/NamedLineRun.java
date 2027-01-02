package dev.oreslang;
import dev.oreslang.compiler.OresCompiler;
import org.graalvm.polyglot.*;
import java.io.*;
import java.util.Base64;
public class NamedLineRun {
 public static void main(String[] args) throws Exception {
  int failures=0;
  System.out.println(com.oracle.truffle.api.Truffle.getRuntime().getName());
  try(var reader=new BufferedReader(new InputStreamReader(System.in)); var ctx=Context.newBuilder(OresLanguage.ID).allowAllAccess(false).build()){
   for(String line; (line=reader.readLine())!=null;){
    String[] parts=line.split(" ");
    String text=new String(Base64.getDecoder().decode(parts[2]));
    String path=parts[0]+".atto";
    boolean namedDiagnostic=parts[1].startsWith("E_NAMED_");
    boolean reject=namedDiagnostic || parts[1].equals("reject");
    try {
      var program=OresCompiler.parseAndTypeCheckStrictAtto(text);
      if(reject) {System.out.println("UNEXPECTED ACCEPT "+path);failures++;continue;}
      try(var lease=OresLanguage.openPrecheckedProgram(path,text,program)){
        long result=ctx.eval(Source.newBuilder(OresLanguage.ID,text,path).mimeType(OresLanguage.MIME_TYPE).buildLiteral()).asLong();
        System.out.println(path+" "+result);
        if(result!=Long.parseLong(parts[1])) failures++;
      }
    }catch(Exception error){
      boolean expected=reject && error instanceof IllegalArgumentException
          && (!namedDiagnostic || error.toString().contains(parts[1]));
      System.out.println((expected?"REJECT ":"FAIL ")+path+" "+error.toString().split("\n")[0]);
      if(!expected)failures++;
    }
   }
  }
  if(failures>0)throw new AssertionError(failures);
 }
}
