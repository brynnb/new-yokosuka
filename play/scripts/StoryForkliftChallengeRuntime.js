import {MeshBuilder,StandardMaterial,Color3,Ray,Vector3} from "../../src/rendering/babylonCore.js";
import {HarborRouteMap} from "../ui/HarborRouteMap.js";

function zoneKey(min,max){
  return `${min?.[0]},${min?.[2]}:${max?.[0]},${max?.[2]}`;
}

function pickupKey(pickup,style){
  return Array.isArray(pickup)?`${pickup[0]},${pickup[2]}:${style||"standard"}`:"";
}

// The normal forklift assembly owns movement, cargo physics and networking.
// This adapter only leases the player's controls/camera and shows the goal;
// the server's accepted cargo observations decide the outcome.
export class StoryForkliftChallengeRuntime {
  constructor({scene,getForklifts,getController,capturePlayerState,restorePlayerState,acquireMovementLock,onIntent,now=()=>performance.now(),createRouteMap=null}){
    Object.assign(this,{scene,getForklifts,getController,capturePlayerState,restorePlayerState,acquireMovementLock,onIntent,now,createRouteMap});this.active=null;
  }

  placeDropZone(owner,view){
    const key=zoneKey(view.dropMin,view.dropMax);
    if(owner.dropZoneKey===key&&owner.marker)return;
    const x=(view.dropMin[0]+view.dropMax[0])/2,z=(view.dropMin[2]+view.dropMax[2])/2;
    const floor=this.scene.pickWithRay(new Ray(new Vector3(x,view.dropMax[1]+5,z),Vector3.Down(),20),mesh=>mesh.isEnabled()&&mesh.metadata?.terrain===true);
    if(!floor?.pickedPoint)throw Error("Delivery destination has no walkable terrain");
    owner.marker?.dispose();
    owner.material?.dispose();
    owner.marker=MeshBuilder.CreateBox("story-delivery-destination",{width:view.dropMax[0]-view.dropMin[0],height:.04,depth:view.dropMax[2]-view.dropMin[2]},this.scene);
    owner.marker.position.set(x,floor.pickedPoint.y+.045,z);
    owner.marker.isPickable=false;
    owner.material=new StandardMaterial("story-delivery-destination",this.scene);
    owner.material.diffuseColor=new Color3(.1,.7,.25);
    owner.material.emissiveColor=new Color3(.05,.35,.1);
    owner.material.alpha=.6;
    owner.marker.material=owner.material;
    owner.dropZoneKey=key;
  }

  placePickupMarker(owner,view){
    if(!Array.isArray(view.pickup))return;
    const key=pickupKey(view.pickup,view.crateStyle);
    if(owner.pickupZoneKey===key&&owner.pickupMarker)return;
    const [x,y,z]=view.pickup;
    const floor=this.scene.pickWithRay(new Ray(new Vector3(x,(y||0)+5,z),Vector3.Down(),20),mesh=>mesh.isEnabled()&&mesh.metadata?.terrain===true);
    if(!floor?.pickedPoint)return;
    owner.pickupMarker?.dispose();
    owner.pickupMaterial?.dispose();
    owner.pickupMarker=MeshBuilder.CreateBox("story-delivery-pickup",{width:2.4,height:.03,depth:2.4},this.scene);
    owner.pickupMarker.position.set(x,floor.pickedPoint.y+.035,z);
    owner.pickupMarker.isPickable=false;
    const isRed=view.crateStyle==="red-marked";
    owner.pickupMaterial=new StandardMaterial("story-delivery-pickup",this.scene);
    owner.pickupMaterial.diffuseColor=isRed?new Color3(.92,.2,.18):new Color3(.92,.68,.12);
    owner.pickupMaterial.emissiveColor=isRed?new Color3(.45,.08,.06):new Color3(.4,.26,.04);
    owner.pickupMaterial.alpha=.45;
    owner.pickupMarker.material=owner.pickupMaterial;
    owner.pickupZoneKey=key;
  }

  updateZoneGlow(owner,view){
    if(!owner.material)return;
    if(view.crateInZone&&(view.crateSettlingMs||0)>0){
      owner.material.diffuseColor=new Color3(.2,.95,.45);
      owner.material.emissiveColor=new Color3(.15,.72,.3);
      owner.material.alpha=.82;
    }else if(view.crateInZone&&view.crateCarrying){
      owner.material.diffuseColor=new Color3(.35,.9,.2);
      owner.material.emissiveColor=new Color3(.2,.55,.1);
      owner.material.alpha=.74;
    }else{
      owner.material.diffuseColor=new Color3(.1,.7,.25);
      owner.material.emissiveColor=new Color3(.05,.35,.1);
      owner.material.alpha=.6;
    }
    if(owner.pickupMarker){
      owner.pickupMarker.setEnabled(!view.crateCarrying);
    }
  }

  async show(prompt,transaction){
    const view=prompt.delivery||prompt.race;
    if(!view)throw Error("Forklift challenge has no vehicle view");
    let owner=this.active;
    if(owner){
      if(owner.transaction!==transaction||owner.token!==prompt.token)throw Error("Delivery ownership changed without cleanup");
      owner.prompt=prompt;
      if(prompt.delivery){
        try{
          this.placeDropZone(owner,view);
          this.placePickupMarker(owner,view);
          this.updateZoneGlow(owner,view);
        }catch(error){this.finish(transaction);throw error;}
        owner.routeMap?.updateDelivery(view);
      }
    }else{
      owner={transaction,token:prompt.token,prompt,controller:new AbortController(),snapshot:this.capturePlayerState(),poll:0,mapTick:0,entered:false};this.active=owner;
      if(prompt.delivery){
        try{
          this.placeDropZone(owner,view);
          this.placePickupMarker(owner,view);
          this.updateZoneGlow(owner,view);
        }catch(error){this.finish(transaction);throw error;}
        if(typeof this.createRouteMap==="function"){
          owner.routeMap=this.createRouteMap();
        }else if(typeof document!=="undefined"){
          owner.routeMap=new HarborRouteMap();
        }
        owner.routeMap?.mount();
        owner.routeMap?.updateDelivery(view);
      }
    }
    if(prompt.race)this.getForklifts().mode.race.setObservedRace(view);
    if(!prompt.ready){this.onIntent("challenge_ready",owner.token);return true;}
    if(owner.entered)return true;
    const start=this.now(),assembly=this.getForklifts(),signal=owner.controller.signal;
    try{
      while(!assembly.fleet.has(view.vehicleId)||(prompt.delivery&&view.cargoId&&!assembly.cargo.physics?.entries.has(view.cargoId))){
        signal.throwIfAborted();if(this.now()-start>30_000)throw Error("Challenge vehicle or crate did not load within 30 seconds");
        await new Promise(resolve=>setTimeout(resolve,25));
      }
      signal.throwIfAborted();
      if(this.active!==owner)return false;
      const entry=assembly.fleet.get(view.vehicleId);
      if(!assembly.mode.enter(entry))throw Error("Assigned delivery forklift could not be entered");
      transaction.releaseMovementLock();transaction.releaseMovementLock=()=>{};
      owner.releasedMovement=true;
      owner.entered=true;this.getController().setFirstPerson(false);this.getController().updateCamera(1);
      if(prompt.race)assembly.mode.race.setObservedRace(view);
      return true;
    }catch(error){if(this.active===owner)this.finish(transaction);throw error;}
  }

  update(transaction,deltaSeconds){
    const o=this.active;if(!o||o.transaction!==transaction||!o.entered)return true;
    o.poll+=deltaSeconds;if(o.poll>=.2&&this.onIntent("challenge_poll",o.token))o.poll=0;
    if(o.prompt.delivery&&o.routeMap){
      o.mapTick+=deltaSeconds;
      if(o.mapTick>=.06){
        o.mapTick=0;
        const view=o.prompt.delivery,assembly=this.getForklifts();
        const vehicleEntry=assembly?.fleet?.get?.(view.vehicleId);
        const vehiclePos=vehicleEntry?.root?.position||vehicleEntry?.position||null;
        const vehicleYaw=Number.isFinite(vehicleEntry?.yaw)?vehicleEntry.yaw:(vehicleEntry?.root?.rotation?.y??0);
        const cargoEntry=view.cargoId?assembly?.cargo?.physics?.entries?.get?.(view.cargoId):null;
        const cargoPos=cargoEntry?.visualRoot?.position||cargoEntry?.position||null;
        o.routeMap.updatePositions({
          vehicle:vehiclePos?{x:vehiclePos.x,z:vehiclePos.z,yaw:vehicleYaw}:null,
          cargo:cargoPos?{x:cargoPos.x,z:cargoPos.z}:null,
        });
      }
    }
    return true;
  }

  finish(transaction){
    const o=this.active;if(!o||o.transaction!==transaction)return false;this.active=null;
    o.controller.abort(new DOMException("Delivery released","AbortError"));
    const errors=[];
    const view=o.prompt.delivery||o.prompt.race;
    for(const cleanup of [
      ()=>{const m=this.getForklifts().mode;if(m.driving&&m.activeId===view.vehicleId)m.exit();},
      ()=>{if(o.prompt.race)this.getForklifts().mode.race.clearObservedRace();},
      ()=>o.marker?.dispose(),
      ()=>o.material?.dispose(),
      ()=>o.pickupMarker?.dispose(),
      ()=>o.pickupMaterial?.dispose(),
      ()=>o.routeMap?.dispose(),
      ()=>this.restorePlayerState(o.snapshot),
    ]){
      try{cleanup();}catch(error){errors.push(error);}
    }
    if(o.releasedMovement)transaction.releaseMovementLock=this.acquireMovementLock();
    if(errors.length)throw new AggregateError(errors,"Delivery cleanup failed");return true;
  }
}
