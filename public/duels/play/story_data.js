// Blood of Icetear, Chapter One: "I Recognise a Wagon". Every spoken word, choice and consequence lives in this one file.
// A scene is a list. ['S','words'] is a line. {ask:[...]} is a choice: {t:label, say:optional spoken line, do:effects, then:[lines], if:condition}.
// {go:fn}, {if:cond, then:[], else:[]} and {do:effects} steer. Effects: {S:+5} approval, {f:'flag'}, {q:['quest',step]}, {xp:n}.
export const WHO={H:['Hannarial'],S:['Solenyra'],Y:['Syrel'],D:['Shaedra'],C:['Caeleira'],A:['Alfar'],M:['Marra Fenn'],O:['Odrin, the miller'],E:['Elsbeth'],P:['Pell'],G:['Baron Garod Khan'],K:['The Barrow King'],W:['Lady Whitewinter'],N:['']};
export const CO={S:'Solenyra',Y:'Syrel',D:'Shaedra'};

export const INTRO=[
 ['N','Six months ago, the elven city of Snoweinter burned. They call it Ashwinter now.'],
 ['N','The fire came in on relief wagons. Grain for the hungry, the seals said. The Queen waved them through.'],
 ['N','Then she signed a peace. The valley of Hailfare went to the humans, and the Rangers were told to go home.'],
 ['N','The Red Rangers did not go home.']];

export const SC={
/* ---------------- camp ---------------- */
camp:[
 ['S','Three wagons went up this valley under the Queen\'s seal. Grain for the hungry. None of them came back down.'],
 ['H','I recognise a wagon.'],
 ['S','I thought you might.'],
 ['D','So we burn them. Quick work. Home for supper.'],
 ['Y','There are people in that valley, Shaedra. Ours and theirs. I would like to sew fewer of them this week.'],
 ['S','The squire can read Imperial cargo marks. It is the one useful thing his uncle ever taught him.'],
 {ask:[
  {t:'"Ask him, then. He has a tongue."',say:'Ask him, then. He has a tongue.',do:{A:12,S:5,D:-3,f:'alfar'},then:[
   ['A','Me? I... yes. I can read them. If they are my uncle\'s marks, I would rather know.'],
   ['D','It speaks.'],
   ['H','It also answers when it is asked. You might try it.']]},
  {t:'"He comes. In front, where I can see him."',say:'He comes. In front, where I can see him.',do:{A:2,D:4,Y:-2,f:'alfar'},then:[
   ['A','Yes, Captain.'],
   ['S','He is mine now, Hannarial. You gave him to me. I will say where he walks.'],
   ['H','Then say it.'],
   ['S','...In front.']]},
  {t:'"He stays with the horses."',say:'He stays with the horses.',do:{A:-8,Y:4},then:[
   ['A','Captain, I can help. The marks...'],
   ['H','You can help the horses.']]}]},
 ['S','Follow the road north. It goes by the old bridge, and then Holloford. Humans, mostly. They have not been told to hate us yet.'],
 {do:{q:['wagons',1]}},{party:1}],

campS:[ // talk to Solenyra at any fire
 {if:g=>g.f.bell1&&!g.f.sb1,then:[{do:{f:'sb1',S:6}},
  ['S','You heard it too. A bell from the Temple. Somebody carried it all this way, and hung it in a tree.'],
  ['H','Fourteen days he spent on that sword. You broke it over your hands.'],
  ['S','The centre was too thin.'],
  ['H','You liked the grip.'],
  ['S','...The grip was good.']]},
 {if:g=>g.f.bell2&&!g.f.sb2,then:[{do:{f:'sb2',S:6}},
  ['S','He called every one of us Big Sister. You tolerated it.'],
  ['H','You endured it.'],
  ['S','The Queen called it a campaign of harassment. She said that one day she would be important enough to have him arrested.'],
  ['H','And he said he believed in her.'],
  ['S','Yes. He would say that to anyone. That was what was wrong with him.']]},
 {if:g=>g.f.bell3&&!g.f.sb3,then:[{do:{f:'sb3',S:12,xp:120,charm:'bell',q:['bells',9]}},
  ['S','You want to ask me if he is in pain.'],
  ['H','I want to ask if you are.'],
  ['S','He says you have got old.'],
  ['H','He says?'],
  ['S','He hums. The rest I make up.'],
  ['S','Take this one. Three bells is a temple. One is only a sound, and I have enough of those in my head.']]},
 {if:g=>!g.f.sA,then:[{do:{f:'sA'}},
  ['H','How is the squire?'],
  ['S','Quiet. He cleans what I give him. He does not cry where he thinks I can hear it.'],
  ['H','And where he thinks you cannot?'],
  ['S','I can always hear it, Hannarial. That is rather the trouble with me.']]},
 {if:g=>g.f.king&&!g.f.sB,then:[{do:{f:'sB'}},
  {if:g=>g.f.bound,then:[['S','He is very cold, that king. He keeps asking me about his door.'],['H','Does it help us?'],['S','Yes. That is not the same as being right. You know that. You asked me anyway.']],
   else:[['S','I would have held him, if you had said the word.'],['H','I know.'],['S','That is what frightens me. Not that I could. That it was easy.']]}]},
 ['S','I am listening. I am always listening. Go on.']],

campY:[
 {if:g=>g.f.mint>=4&&!g.f.pell,then:[['Y','You found the coldmint. Good. Take me to him, or take it to him yourself. He is in the long barn in Holloford.']]},
 {if:g=>!g.f.yA,then:[{do:{f:'yA'}},
  ['H','You will not look at him.'],
  ['Y','At whom?'],
  ['H','Syrel.'],
  ['Y','He carried my sister\'s necklace in a bag with his socks. He did not know. I know that he did not know. It does not help.'],
  {ask:[
   {t:'"You do not have to forgive him. Only stop looking through him."',say:'You do not have to forgive him. Only stop looking through him.',do:{Y:10,A:5,f:'softY'},then:[['Y','That is a very small thing to ask. It is odd how heavy it is.']]},
   {t:'"Then do not look. I need your hands, not your eyes."',say:'Then do not look. I need your hands, not your eyes.',do:{Y:-4},then:[['Y','You always did know what people were for.']]},
   {t:'"I should have sent him home in pieces."',say:'I should have sent him home in pieces.',do:{Y:-8,D:4,A:-6},then:[['Y','Pieces are what I am left with every time, Hannarial. I would like something whole for once.']]}]}]},
 {if:g=>!g.f.yB&&g.q.wagons>=3,then:[{do:{f:'yB',q:['mercy',1]}},
  ['Y','There is a boy in the long barn in Holloford. One of theirs. The villagers are hiding him from everyone, us included.'],
  ['Y','His leg has gone black at the edge. I need coldmint, four good handfuls. It grows where the snow is thin.'],
  ['H','He is an Imperial soldier.'],
  ['Y','He is nineteen. So was she.']]},
 ['Y','Hold still. There is blood on you. ...It is not yours. Carry on.']],

campD:[
 {if:g=>g.f.troll&&!g.f.dB,then:[{do:{f:'dB'}},['D','I dreamed about that troll last night. It was a lovely dream. We should do it again.']]},
 {if:g=>!g.f.dA,then:[{do:{f:'dA',q:['troll',1]}},
  ['D','There is a troll in the east rocks. Old Splitjaw, the humans call it. It has eaten two scouts and a horse. I would like it.'],
  ['H','The troll?'],
  ['D','Well, not the horse.'],
  ['H','We are here for Garod Khan.'],
  ['D','And he will still be a rat tomorrow. A troll that size moves on. Think of my feelings.']]},
 ['D','You are thinking. I can see it from here. It is putting me off my food.']],

campA:[
 {if:g=>g.f.alfar&&!g.f.aA,then:[{do:{f:'aA'}},
  ['A','Captain. I did not touch the berries. Someone else moved the berries.'],
  ['H','There are no berries.'],
  ['A','No. Sorry. Habit.'],
  {ask:[
   {t:'(Say nothing. Let it be funny.)',do:{A:6},then:[['A','...Was that a smile?'],['H','No.'],['A','No. Of course not, Captain.']]},
   {t:'"Your hand. Does it still hurt?"',say:'Your hand. Does it still hurt?',do:{A:10,Y:3},then:[['A','Only when it is cold. Or when I hold something. Or when it is a day.'],['H','I broke it because you were late.'],['A','Thirteen seconds. I remember.'],['H','So do I.']]},
   {t:'"Then stop talking and check the straps."',say:'Then stop talking and check the straps.',do:{A:-4,D:2},then:[['A','Yes, Captain.']]}]}]},
 {if:g=>g.q.wagons>=6&&!g.f.aB,then:[{do:{f:'aB'}},
  ['A','They cheered my uncle in the streets, you know. After Snoweinter. I was at the window. My mother closed the shutters.'],
  ['H','What did you do?'],
  ['A','I asked her why. She said, "So that you will remember one house that did not clap."'],
  ['H','...'],
  ['H','Your mother is an unusual woman.'],
  ['A','You have no idea, Captain.']]},
 ['A','The packs are dry. The tea is hot. I believe it is on the correct side of the tray.']],

/* ---------------- the road ---------------- */
wreckSee:[['H','Slowly. Something has been eating here.']],
rut:[['H','These ruts are a hand deep. Grain does not weigh that much.'],{do:{f:'clue1'}}],
floor:[['H','Sacking. Under the sacking, planks. Under the planks, an iron arm as long as a man, wrapped in oiled wool.'],{do:{f:'clue2',item:'pin'}},
 {if:g=>g.with('D'),then:[['D','That is not a plough.']]}],
mark:[{if:g=>g.f.alfar,then:[
  ['A','That is not a granary mark. It is a siege train. My uncle\'s clerks used it. The number means... the eleventh piece of twelve.'],
  ['H','You are certain.'],
  ['A','I copied out four hundred of them when I was nine. It was a punishment. I had stolen a honey cake.'],{do:{A:4,f:'marked'}}],
  else:[['H','A mark burned into the wood. An eye, and a number. I cannot read it.'],['H','I left the one person who could with the horses.']]},{do:{f:'clue3'}}],
wreckDone:[
 ['H','He is building it here. The same way. The same road. The same kindness.'],
 {if:g=>g.with('S'),then:[['S','Then he is here himself. He never lets anyone else count the pieces.']]},
 {if:g=>g.with('Y'),then:[['Y','You have gone very quiet, Hannarial.']]},
 {if:g=>g.with('D'),then:[['D','Say the name. You always feel better when you say the name.']]},
 ['H','Baron Garod Khan.'],{do:{xp:80,q:['wagons',3]}}],

/* ---------------- Holloford ---------------- */
marra:[
 ['M','That is close enough. We had elves come through last winter. They were running. You do not look like you are running.'],
 ['H','No.'],
 ['M','Marra Fenn. I speak for Holloford, since everybody better at it is dead or gone up the hill.'],
 {ask:[
  {t:'"What is up the hill?"',say:'What is up the hill?',do:{Y:2},then:[]},
  {t:'"I am looking for three wagons."',say:'I am looking for three wagons.',then:[['M','Everybody is looking for something. I am looking for eleven people.']]},
  {t:'"Lower the pitchfork. It is upside down."',say:'Lower the pitchfork. It is upside down.',do:{D:5},then:[['M','...So it is. It has been that sort of month.']]}]},
 ['M','Soldiers came to the Old Watch and took eleven of us to carry stone. A week, they said. It has been five.'],
 ['M','And now the dead are walking out of the barrow. Nine nights running. Your dead, by the look of them. Tall.'],
 {ask:[
  {t:'"I will bring your people back."',say:'I will bring your people back.',do:{Y:8,A:5,S:2,D:-2,f:'promise'},then:[['M','I have been promised things by better dressed people than you.'],['M','But they did not look me in the eye. So. Thank you.']]},
  {t:'"I came for one man. If your people are in the way, move them."',say:'I came for one man. If your people are in the way, move them.',do:{D:6,Y:-8,A:-4},then:[['M','There it is. For a moment I thought you were going to be different from the last lot.']]},
  {t:'"Where did the wagons stop?"',say:'Where did the wagons stop?',then:[]}]},
 ['M','Your wagons stop at the mill, before they go on up. Ask Odrin. He has ground nothing since the first snow, and he eats very well.'],
 {do:{q:['wagons',4]}}],
marra2:[
 {if:g=>g.f.end,then:[{if:g=>g.f.saved,then:[['M','Eleven went up the hill. I have counted them four times. Eleven.'],['M','I do not know what an elf eats. But there is a pot on, and there is a chair.']],
   else:[['M','Eleven went up the hill. Five came down.'],['M','I heard that you nearly had him. I hope that keeps somebody warm.']]}],
  else:[{if:g=>g.f.king&&!g.f.mK,then:[{do:{f:'mK',xp:40}},['M','It was quiet last night. First time in ten. I lay awake anyway, waiting for it not to be.']]},
   ['M','Mind the ice by the well. We are short enough of people as it is.']]}],

odrin:[
 ['O','Mill is shut. No grain.'],
 ['H','There is flour on your boots, and none on your stones.'],
 {ask:[
  {t:'(Show him the iron from the wagon.)',if:g=>g.f.clue2,do:{S:4,A:4,xp:40,f:'proof'},then:[['H','This came out of your grain.'],['O','...Oh.'],['O','Oh, you had better sit down. No. I had better sit down.']]},
  {t:'"Somebody has frightened you. Tell me who, and you will have somebody worse on your side."',say:'Somebody has frightened you. Tell me who, and you will have somebody worse on your side.',do:{Y:8,S:4},then:[['O','Worse than him?'],['H','He burned my city. Yes. Worse than him.']]},
  {t:'"I have been told I am unkind to men who lie to me. I have not started yet."',say:'I have been told I am unkind to men who lie to me. I have not started yet.',do:{D:8,Y:-8,A:-6,f:'cruel'},then:[['O','Please. Please, my lady. Not the hands. I need the hands.'],{if:g=>g.f.alfar,then:[['A','Tell her. She does count the seconds.']]}]}]},
 ['O','They have my girl. My Elsbeth. They took her the first night, so that I would be sensible.'],
 ['O','They said grain. I knew that it was not grain. Gods forgive me, I let them through. I let them through nine times.'],
 {ask:[
  {t:'"I have seen men do worse for less. Go home, Odrin."',say:'I have seen men do worse for less. Go home, Odrin.',do:{Y:12,S:6,A:8,D:-5,f:'mercy'},then:[['O','I do not... I do not know what to do with that.'],['H','No. Neither do I, yet.']]},
  {t:'"When this is over, you will tell Marra Fenn what you did."',say:'When this is over, you will tell Marra Fenn what you did.',do:{S:4,Y:2,A:2,f:'answer'},then:[['O','She will never sell me an egg again.'],['H','I imagine you will live.']]},
  {t:'"Tie him to his own millstone."',say:'Tie him to his own millstone.',do:{D:8,Y:-12,A:-10,S:-3,f:'chained'},then:[['D','Finally.'],['O','My girl. My lady, my girl!'],['H','I heard you.']]}]},
 ['O','They are up at the Old Watch. But you cannot go by the road, not now. They took their throwing stones out of the barrow.'],
 ['O','And whatever was under the stones came up to ask about it. They walk the road from dusk. They stand at the Watch gate and knock.'],
 {do:{q:['wagons',5],xp:60}}],
odrin2:[{if:g=>g.f.saved||g.f.end,then:[{if:g=>g.f.elsbeth,then:[['O','She is asleep. She has been asleep for a whole day. I keep going in to check.']],else:[['O','The mill is shut.']]}],else:[['O','Bring her back. I will grind you flour until I die. I know that is not much. It is what there is.']]}],

pell0:[
 ['P','I have a knife. I am not going to use it. I would just like you to know that I have one.'],
 ['H','Your leg is rotting.'],
 ['P','Yes, my lady. I had noticed.'],
 {if:g=>g.q.mercy<1,then:[{do:{q:['mercy',1]}},{if:g=>g.with('Y'),then:[['Y','Coldmint. Four good handfuls, where the snow is thin. Quickly, Hannarial.']],else:[['H','Coldmint would draw it. Syrel would want four handfuls. She would also want me to be polite.']]}]}],
pell:[
 {ask:[
  {t:'(Give the coldmint. Let him be treated.)',do:{Y:18,A:6,D:-3,xp:90,f:'pell',q:['mercy',9]},then:[
    {if:g=>g.with('Y'),then:[['Y','This will hurt. I am not going to pretend that it will not.'],['P','My mother used to say that, my lady. Just before.'],['Y','Then she was a good nurse. Breathe.']],else:[['H','Chew half. Bind the rest. If you die after this I will take it personally.']]},
    ['P','He does not attack walls, you know. The Baron. He finds out who opens them.'],
    ['P','The word at the postern is "harvest". They change it when they remember. They do not remember.']]},
  {t:'"First, tell me how to get into the Old Watch."',say:'First, tell me how to get into the Old Watch.',do:{S:4,Y:2,xp:70,f:'pell',q:['mercy',9]},then:[
    ['P','The postern. The word is "harvest". Can I have the leaves now, please?'],['H','Yes.'],['P','You could have just asked, my lady. I would have told you.']]},
  {t:'(Keep the coldmint. He is Imperial.)',do:{Y:-20,A:-10,D:4,f:'pellno',q:['mercy',8]},then:[
    ['P','That is fair. We burned your trees.'],['P','I was cooking, that day. I was not even... Never mind.']]}]}],
pell2:[{if:g=>g.f.pellno,then:[['N','The straw is still warm. Someone has folded his hands.']],else:[['P','I can feel my toes. I did not think that I would miss them so much.']]}],

/* ---------------- the barrow ---------------- */
barrowIn:[
 {if:g=>g.with('S'),then:[['S','Stop. ...They are not angry. I thought that they would be angry. They are cold.']],else:[['H','The air is wrong here. Solenyra would have a word for it.']]},
 {if:g=>g.with('D'),then:[['D','Can they feel it? When I cut them? Because if not, it hardly seems worth the trip.']]}],
kingUp:[['K','Who takes the stones from my door?'],['H','Not I.'],['K','You are all the same height, from down here.']],
kingDown:[
 ['K','So cold. We only wanted the door shut.'],
 ['S','His soul has come loose, Hannarial. I can hold it. It would serve us. He would never be cold again. He would never be anything again.'],
 {ask:[
  {t:'"Let him go."',say:'Let him go.',do:{S:6,Y:8,A:4,f:'king'},then:[['S','...Yes.'],['S','I would have said the same. To anyone else.']]},
  {t:'"What would Golian say?"',if:g=>g.f.bell1,say:'What would Golian say?',do:{S:20,Y:6,f:'king',charm:'golian'},then:[['S','That I am being heavy handed.'],['S','He would be right. He was right about other things. I never once told him so.'],['H','Tell him now.'],['S','I think that he heard you.']]},
  {t:'"Take him. We need the strength."',say:'Take him. We need the strength.',do:{S:-6,Y:-14,D:6,f:'king',f2:'bound',charm:'king'},then:[['S','That is twice, then.'],['H','What is?'],['S','Twice that I have broken the oldest law of my House. The first time, nobody asked me to.']]}]},
 ['H','Put the stones back over his door.'],
 {do:{xp:220,q:['wagons',6]}}],

/* ---------------- the Old Watch ---------------- */
watch:[
 ['C','High-Captain. Twelve Rangers in the trees, and one very bored bow.'],
 ['H','How many?'],
 ['C','Thirty that I can see. He has put up banners. He wants to be found.'],
 {ask:[
  {t:'"Through the front gate. Loudly."',say:'Through the front gate. Loudly.',do:{D:10,Y:-4,f:'loud'},then:[['C','Finally. My fingers were going to sleep.']]},
  {t:'"The postern. The word is harvest. Prisoners first."',if:g=>g.f.pell,say:'The postern. The word is harvest. Prisoners first.',do:{Y:10,S:8,A:6,xp:60,f:'quiet'},then:[['C','You have been talking to people. It suits you.']]},
  {t:'"Thin them from the trees. Then we go in."',say:'Thin them from the trees. Then we go in.',do:{S:6,f:'thin'},then:[['C','Six down before he knows it is raining. Give me a slow count of twenty.']]}]},
 {do:{q:['wagons',7]}}],
elsbeth:[
 ['E','You are not one of his.'],
 ['H','No.'],
 {if:g=>g.f.cruel||g.f.chained,then:[['E','Did my father send you?'],['H','Your father talked.'],['E','That is not what I asked.']],
  else:[['E','Did my father send you?'],['H','Your father told me the truth. It cost him something.'],['E','Then he has got braver. Or I have been gone a long time.']]},
 ['E','They put the others in the granary, against the north wall. He said that if anybody came for us, he would light it.'],
 ['E','He said it so nicely.'],
 {do:{f:'elsbeth',xp:60,Y:4}}],
engine:[['H','Twelve pieces. He is one short.'],{do:{f:'engine'}}],
garod:[
 ['G','High-Captain Icetear. You searched the wagons this time. I am almost proud.'],
 {ask:[
  {t:'"You burned my city."',say:'You burned my city.',do:{S:3},then:[['G','Your Queen opened the gate. I only asked politely.']]},
  {t:'"Every Ranger I have learns one name."',say:'Every Ranger I have learns one name.',do:{S:4,D:4},then:[['G','And I never learned any of theirs. That is the difference between us, Captain. You carry the dead. I carry the next bridge.']]},
  {t:'(Draw your sword.)',do:{D:8},then:[['G','Yes. I did wonder how long the conversation would last.']]}]}],
fire:[
 ['G','Enough. Look behind you, Captain.'],
 ['G','Here is what I know about you. You will stand there one breath too long, choosing.']],
CHOICE:{time:14,ask:[
  {t:'Open the granary',f:'saved'},
  {t:'After him',f:'chased'}]},
save:[
 ['A','There are people at the back! The roof is... Captain, there are people at the back!'],
 ['H','Then stop telling me, and fetch them.'],
 ['S','The beam is going. Go. I have it.'],
 ['H','Solenyra.'],
 ['S','I have it!'],
 ['N','Nine. Ten. Someone carrying someone. Eleven.'],
 ['S','So this is what it weighed.'],
 ['H','Everyone is out. Let go, Solenyra.'],
 ['S','He did not.'],
 ['H','I know. Let go.'],
 {do:{S:25,Y:20,A:18,D:4,xp:400}}],
chase:[
 ['G','You chose well. I would have.'],
 ['H','Turn round.'],
 ['G','You had your sword in my shoulder, and I am still the one who is leaving. Think about that, on the way down.'],
 ['N','The north wall drops forty feet to the ice. He does not look first. He never does.'],
 ['N','Behind you, very quietly, the granary roof comes in.'],
 ['S','I held it as long as I could.'],
 {do:{S:-25,Y:-25,A:-10,D:8,xp:400,f2:'wound'}}],
ledger:[
 {if:g=>g.f.saved,then:[['A','He left this on the table. His ledger. I thought... he counts everything. Someone ought to read it.'],['H','Your hands are burned.'],['A','Yes. I picked it up with those.']],
  else:[['H','His ledger. He dropped it when I hit him.']]},
 ['H','Wagons. Roads. Rotations of the guard. Prices.'],
 ['H','Some of these names are elven.'],
 {do:{item:'ledger',f:'end',q:['wagons',9]}}],

/* ---------------- the last night ---------------- */
last:[
 {if:g=>g.f.saved,then:[
  ['D','He got away.'],
  ['H','Yes.'],
  ['D','You had him, and you went and opened a door.'],
  ['H','Yes.'],
  ['D','...I am not saying that it was wrong. I am only saying that I would have had his head on a stick by now, and we would all be feeling much more cheerful.'],
  ['Y','Hold still.'],
  ['A','Syrel, I...'],
  ['Y','I said hold still. These will blister.'],
  ['Y','I kept the necklace. I am keeping it. That is all that I have for you tonight.'],
  ['A','That is plenty.']],
 else:[
  ['D','You hurt him. I saw the snow. That is a proper amount of red.'],
  ['Y','Six.'],
  ['H','I know.'],
  ['Y','I would like you to say the number, Hannarial. I had to wash them. You can say the number.'],
  ['H','Six.'],
  ['S','I held it as long as I could. I keep telling him that. He does not say anything back.']]},
 {if:g=>g.ap.A>=14,then:[
  ['A','Captain. This was in my bag when I came to you. It has your name on it.'],
  ['A','I should have given it to you on the first day. I was afraid of what you would do. I still am.'],
  {ask:[
   {t:'(Take it. Put it inside your coat.)',do:{f:'letterKept'},then:[['H','Go to bed, squire.'],['A','Yes, Captain.'],['H','Alfar.'],['A','Captain?'],['H','...Mind the hands.']]},
   {t:'(Open it here, by the fire.)',do:{f:'letterOpen'},then:[['N','The seal is a small one, and the hand is a woman\'s. It begins: "To High-Captain Hannarial."'],['N','You read the first line. Then you read it again.']]},
   {t:'"Give it to me when you are not afraid."',say:'Give it to me when you are not afraid.',do:{f:'letterBack',A:10},then:[['A','That could be some time.'],['H','I am an elf.']]}]}],
 else:[
  ['A','Captain. There is... no. It is nothing. Good night.'],
  ['N','There is the corner of a letter in his satchel. He sees you see it. He closes the flap.'],{do:{f:'letterNo'}}]}],

/* ---------------- the mountain ---------------- */
dragon:[
 ['W','Small cold thing. You carry my winter in your name, and you have never once asked it a question.'],
 ['H','I did not know that there was anybody to ask.'],
 ['W','No. You people build a house on a hill and never wonder why the hill is warm.'],
 ['W','I told a girl something once. She did not listen. I will tell you, and you will not listen either, and then I will go back to sleep.'],
 ['W','Justice asks what someone has done. Revenge, in the end, asks only who they are. Which one did you bring up my mountain?'],
 {ask:[
  {t:'"Justice."',say:'Justice.',do:{f:'dragon'},then:[['W','Everybody says so.']]},
  {t:'"Revenge."',say:'Revenge.',do:{f:'dragon',D:4},then:[['W','Honest. It will not feel good. People are always so surprised by that.']]},
  {t:'"I do not know yet."',say:'I do not know yet.',do:{f:'dragon',S:6,Y:6,f2:'true'},then:[['W','Ah.'],['W','That is the first true thing that anyone has said to me in an age.']]}]},
 ['W','Take a little of the cold. It was yours already. And shut the door. There is a draught.'],
 {do:{xp:200,charm:'winter',q:['ice',9]}}],

trollDown:[
 ['D','It is still breathing. Let me have a moment with it.'],
 {ask:[
  {t:'"Quickly, Shaedra."',say:'Quickly, Shaedra.',do:{Y:6,A:4,S:3,D:-3},then:[['D','You used to be fun.'],['D','...There. It did not feel a thing. I hope you are happy.']]},
  {t:'"Enjoy yourself."',say:'Enjoy yourself.',do:{D:14,Y:-8,A:-6},then:[['D','I always said that you were the nice one.']]}]},
 {do:{xp:180,f:'troll',charm:'tusk',q:['troll',9]}}],

bell1:[['N','It is cracked, and no bigger than a plum. When it rings, every bird in the wood stops.'],{do:{f:'bell1',xp:40}}],
bell2:[['N','The rope is a child\'s hair ribbon. Someone tied it with great care.'],{do:{f:'bell2',xp:40}}],
bell3:[['N','This one is already ringing. There is no wind.'],{do:{f:'bell3',xp:40}}]
};

/** Things companions say while you walk. [who, line, condition] */
export const BARKS=[
 ['D','If anybody asks, I was watching the left side. The whole time. Very alert.'],
 ['S','There are eleven birds in that tree. There were twelve.'],
 ['Y','You are favouring your right foot. No, do not tell me that you are not.'],
 ['D','I miss the tavern. I miss the noise. I even miss the stew, and I have seen what goes into it.'],
 ['S','Golian would have liked that bridge. He would have told us about it for an hour.'],
 ['Y','Hansall used to say that gardens survive because walls surround them. He never said who has to stand on the wall.'],
 ['S','The wall in the north is empty, Hannarial. I think about that. When it is quiet, I think about it a good deal.'],
 ['D','Humans build their doors so low. It is like being shouted at by a house.'],
 ['Y','That is yarrow. That is wolfsbane. Do not mix them up again, Shaedra.'],
 ['D','It was one time. He got better.'],
 ['S','She walks this fast when she is angry. She also walks this fast when she is not.']];
export const FIGHT={S:['Enough.','Stay down.','Go where you are sent.','I can see you.'],Y:['This will hurt.','Breathe. While you can.','Behind you!','Hold still.'],D:['Oh, he is a big one!','Mine!','Dance with me!','Is that all of you?'],H:['Hold the line!','With me!','Forward!','No prisoners who can lift a sword.'],C:['Loose!','Left side. Now.']};

export const QUEST={
 wagons:{n:'The Queen\'s Wagons',s:{1:'Follow the road north to the wrecked wagon.',2:'Search the wreck.',3:'Go on to Holloford, over the bridge.',4:'Ask the miller about the wagons.',5:'Put the dead to rest at the barrow.',6:'Meet Caeleira below the Old Watch.',7:'Take the Old Watch. Free the prisoners.',8:'Baron Garod Khan.',9:'Return to the fire.',10:'Done.'}},
 bells:{n:'Soul Bells',s:{1:'Someone hung temple bells in these woods. Find three, then talk to Solenyra.',9:'Done. Solenyra gave you one to keep.'}},
 mercy:{n:'The Quiet Mercy',s:{1:'Gather four handfuls of coldmint for the soldier in the long barn.',2:'Take the coldmint to Pell, in the long barn in Holloford.',8:'You kept the coldmint.',9:'Done. The boy will keep his leg.'}},
 troll:{n:'Something Worth Hitting',s:{1:'Hunt Old Splitjaw in the east rocks.',9:'Done. Shaedra has a tusk.'}},
 ice:{n:'What Sleeps Under the Ice',s:{1:'The mountain is warm. Climb to the hollow in the north and find out why.',9:'Done. She has gone back to sleep.'}}};

export const CHARM={
 bell:['Soul Bell','A cracked bell no bigger than a plum. Your Rangers stand 45% longer.',{men:3}],
 golian:['Golian\'s Rivet','From a sword that was snapped in two. The grip was good. You hit 20% harder.',{dmg:2}],
 king:['The Barrow\'s Cold','A king is in it. He keeps asking about his door. Power fills 54% faster.',{pow:3}],
 winter:['Whitewinter\'s Patience','A little of the cold. It was yours already. Power fills 36% faster, and you take 9% less harm.',{pow:2,arm:1}],
 tusk:['Splitjaw\'s Tusk','Shaedra polished it. She wants you to know that. You hit 10% harder and tire less.',{dmg:1,sta:1}],
 ring:['Ranger\'s Knot','Red thread, tied by someone who came back. You take 18% less harm.',{arm:2}],
 iron:['Blue Ranger Buckle','They forged what the others carried. You take 9% less harm. Rangers stand longer.',{arm:1,men:1}],
 feather:['Harrow Feather','White, and heavier than it should be. Climbing and running tire you 24% less.',{sta:2}]};

/** Pages to find. Lines marked with * are quoted from Lash's own world bible. */
export const PAGE=[
 ['Hansall\'s warning','"When rulers inherit peace, they begin believing strength is an embarrassment belonging to less civilised generations. Never make that mistake." *'],
 ['On the four Houses','"They did not ask how heroes defeat monsters. They asked what the monster required to stay alive, then removed it." *'],
 ['Nyxthorn doctrine','"Darkness is not evil. Darkness is merely where sight fails. A shadow can hide a murderer. It can also hide a child from a murderer." *'],
 ['The Blue Rangers at Snoweinter','"Smiths who had spent centuries forging armour tore burning beams off trapped civilians with their hands, opened escape routes, held them, and died inside them." *'],
 ['A lesson at the forge','"You didn\'t have to break it." "Then how would we know?" *'],
 ['What victory looks like','"Not banners. Not dead enemies. Children who had the luxury of being ridiculous." *'],
 ['The Greywall Order','"Human strength was not enough." It is carved over every door they have. *'],
 ['On gardens','"Gardens survived because walls surrounded them." *'],
 ['A cook\'s note, unsigned','The Baron takes his tea at six and his reports at seven. He asks after your family. He writes the answers down.'],
 ['A child\'s slate','Eleven strokes, in chalk. Under them, in a different hand: "Back in a week. Be good for Marra."']];

export const ENDS=g=>{const f=g.f,o=[];
 o.push(['Holloford',f.saved?'Eleven went up the hill. Eleven came down. They named nothing after her. They left a lamp in the window on the road side, and it has not gone out.':'Eleven went up the hill. Five came down. The lamp in the window on the road side was not lit again that winter.']);
 o.push(['Odrin, the miller',f.chained?'They cut him loose in the morning. He never asked what became of the elves.':f.mercy?'He told Marra Fenn himself, on the third day, with his hat in his hands. She sold him the egg.':'He told Marra Fenn what he had done. She did not speak to him until spring.']);
 o.push(['The Barrow King',f.bound?'His door stands open, and there is nobody behind it. Solenyra talks in her sleep now. It is not her voice.':'The stones went back. It snowed on them that same night, and nothing has disturbed it.']);
 if(f.pell)o.push(['Pell','He walks with a stick. He does not go home. He cooks.']);else if(f.pellno)o.push(['Pell','Nineteen.']);
 if(f.troll)o.push(['Old Splitjaw','The scouts have stopped going the long way round. Shaedra has told the story eleven times, and it has grown four feet.']);
 if(f.dragon)o.push(['Lady Whitewinter','She sleeps. The mountain is warm. '+(f.true?'She is dreaming about someone who did not know.':'Nobody listens, but she did expect that.')]);
 o.push(['The letter',f.letterOpen?'She read it twice, and burned nothing, and said nothing. In the morning the berries were on the wrong side, and she ate them.':f.letterKept?'It is inside her coat. She has not opened it. She knows exactly where it is.':f.letterBack?'It is in his satchel. He takes it out at night, and puts it back.':'It is in his satchel, under everything else.']);
 o.push(['Baron Garod Khan',f.chased||f.wound?'There was blood on the ice for half a mile. Then there was a road, and a wagon.':'He is alive. He is counting. There is a ledger that he misses.']);return o};
